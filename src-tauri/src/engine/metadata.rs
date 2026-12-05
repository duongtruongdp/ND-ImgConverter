use std::fs::{self, File};
use std::io::{BufReader, Write};
use std::path::Path;
use exif::{In, Reader, Tag};
use image::{ImageDecoder, ImageReader};
use img_parts::{
    jpeg::{markers as jpeg_markers, Jpeg, JpegSegment},
    png::{Png, PngChunk},
    riff::{RiffChunk, RiffContent},
    webp::{WebP, CHUNK_XMP},
    Bytes, ImageEXIF,
};
use lcms2::{InfoType, Locale, Profile};

use crate::models::conversion::OutputFormat;

#[derive(Debug, Default, Clone)]
pub struct ExtractedMetadata {
    pub camera_model: Option<String>,
    pub lens_model: Option<String>,
    pub iso: Option<u32>,
    pub f_number: Option<String>,
    pub exposure_time: Option<String>,
    pub has_gps: bool,
}

/// Đọc thông số EXIF kỹ thuật từ file gốc
pub fn extract_exif_info(file_path: &Path) -> ExtractedMetadata {
    let mut meta = ExtractedMetadata::default();

    let file = match File::open(file_path) {
        Ok(f) => f,
        Err(_) => return meta,
    };

    let mut bufreader = BufReader::new(&file);
    let exifreader = Reader::new();
    if let Ok(exif) = exifreader.read_from_container(&mut bufreader) {
        // Camera Model
        if let Some(field) = exif.get_field(Tag::Model, In::PRIMARY) {
            meta.camera_model = Some(field.display_value().to_string().replace('"', ""));
        }

        // Lens Model
        if let Some(field) = exif.get_field(Tag::LensModel, In::PRIMARY) {
            meta.lens_model = Some(field.display_value().to_string().replace('"', ""));
        }

        // ISO
        if let Some(field) = exif.get_field(Tag::PhotographicSensitivity, In::PRIMARY) {
            if let Some(val) = field.value.get_uint(0) {
                meta.iso = Some(val);
            }
        }

        // F-Number
        if let Some(field) = exif.get_field(Tag::FNumber, In::PRIMARY) {
            meta.f_number = Some(format!("f/{}", field.display_value()));
        }

        // Exposure Time
        if let Some(field) = exif.get_field(Tag::ExposureTime, In::PRIMARY) {
            meta.exposure_time = Some(format!("{}s", field.display_value()));
        }

        // Kiểm tra toạ độ GPS
        meta.has_gps = exif.get_field(Tag::GPSLatitude, In::PRIMARY).is_some();
    }

    meta
}

/// Extract the raw embedded ICC profile without guessing from the file extension.
pub fn extract_embedded_icc(file_path: &Path) -> Result<Option<Vec<u8>>, String> {
    let reader = ImageReader::open(file_path)
        .map_err(|error| format!("Could not open image for ICC inspection: {error}"))?
        .with_guessed_format()
        .map_err(|error| format!("Could not identify image format for ICC inspection: {error}"))?;
    let mut decoder = reader
        .into_decoder()
        .map_err(|error| format!("Could not create image decoder for ICC inspection: {error}"))?;
    decoder
        .icc_profile()
        .map_err(|error| format!("Could not read embedded ICC profile: {error}"))
}

pub fn describe_color_profile(file_path: &Path) -> String {
    match extract_embedded_icc(file_path) {
        Ok(Some(profile_bytes)) => match Profile::new_icc(&profile_bytes) {
            Ok(profile) => profile
                .info(InfoType::Description, Locale::none())
                .filter(|description| !description.trim().is_empty())
                .map(|description| format!("Embedded ICC: {description}"))
                .unwrap_or_else(|| "Embedded ICC profile".to_string()),
            Err(_) => "Embedded ICC (unrecognized)".to_string(),
        },
        Ok(None) => "Untagged (assumed sRGB)".to_string(),
        Err(_) => "Color profile unavailable".to_string(),
    }
}

/// Embed the profile that describes the pixels after the requested transform.
/// Only containers with a portable ICC carrier are modified; other formats remain
/// explicitly format-dependent rather than receiving a misleading tag.
pub fn embed_icc_profile(output_path: &Path, format: &OutputFormat, profile: &[u8]) -> Result<(), String> {
    let original = fs::read(output_path)
        .map_err(|error| format!("Could not read encoded output for ICC embedding: {error}"))?;
    let embedded = match format {
        OutputFormat::Jpeg => embed_jpeg_icc(&original, profile)?,
        OutputFormat::Png => embed_png_icc(&original, profile)?,
        OutputFormat::Webp => embed_webp_icc(&original, profile)?,
        _ => original,
    };
    fs::write(output_path, embedded)
        .map_err(|error| format!("Could not write ICC-tagged output: {error}"))
}

fn embed_jpeg_icc(data: &[u8], profile: &[u8]) -> Result<Vec<u8>, String> {
    if data.len() < 2 || data[..2] != [0xff, 0xd8] {
        return Err("Encoded JPEG output has an invalid SOI marker".into());
    }
    let mut output = Vec::with_capacity(data.len() + profile.len() + 32);
    output.extend_from_slice(&data[..2]);
    for (index, chunk) in profile.chunks(65519).enumerate() {
        let payload_len = 14usize.checked_add(chunk.len()).ok_or_else(|| "ICC JPEG segment overflowed".to_string())?;
        if payload_len + 2 > u16::MAX as usize || index >= 255 {
            return Err("ICC profile is too large for JPEG embedding".into());
        }
        output.extend_from_slice(&[0xff, 0xe2]);
        output.extend_from_slice(&((payload_len + 2) as u16).to_be_bytes());
        output.extend_from_slice(b"ICC_PROFILE\0");
        output.push((index + 1) as u8);
        output.push((profile.chunks(65519).len()) as u8);
        output.extend_from_slice(chunk);
    }
    output.extend_from_slice(&data[2..]);
    Ok(output)
}

fn png_chunk(kind: &[u8; 4], payload: &[u8]) -> Vec<u8> {
    let mut chunk = Vec::with_capacity(payload.len() + 12);
    chunk.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    chunk.extend_from_slice(kind);
    chunk.extend_from_slice(payload);
    let crc = crc32fast::hash(&chunk[4..]);
    chunk.extend_from_slice(&crc.to_be_bytes());
    chunk
}

fn embed_png_icc(data: &[u8], profile: &[u8]) -> Result<Vec<u8>, String> {
    const PNG_SIGNATURE: [u8; 8] = [137, 80, 78, 71, 13, 10, 26, 10];
    if data.len() < 8 || data[..8] != PNG_SIGNATURE {
        return Err("Encoded PNG output has an invalid signature".into());
    }
    let mut compressed = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
    compressed.write_all(profile).map_err(|error| format!("Could not compress ICC profile: {error}"))?;
    let compressed = compressed.finish().map_err(|error| format!("Could not finish ICC profile compression: {error}"))?;
    let mut payload = b"ND MediaFlow\0\0".to_vec();
    payload.extend_from_slice(&compressed);

    let mut output = data[..8].to_vec();
    let mut cursor = 8;
    let mut inserted = false;
    while cursor < data.len() {
        if cursor + 12 > data.len() { return Err("Encoded PNG output ends inside a chunk".into()); }
        let length = u32::from_be_bytes(data[cursor..cursor + 4].try_into().unwrap()) as usize;
        let end = cursor.checked_add(length + 12).ok_or_else(|| "PNG chunk length overflowed".to_string())?;
        if end > data.len() { return Err("Encoded PNG output contains an invalid chunk".into()); }
        let kind: [u8; 4] = data[cursor + 4..cursor + 8].try_into().unwrap();
        if !inserted && &kind == b"IDAT" {
            output.extend_from_slice(&png_chunk(b"iCCP", &payload));
            inserted = true;
        }
        output.extend_from_slice(&data[cursor..end]);
        cursor = end;
    }
    if !inserted { return Err("Encoded PNG output has no IDAT chunk".into()); }
    Ok(output)
}

fn embed_webp_icc(data: &[u8], profile: &[u8]) -> Result<Vec<u8>, String> {
    if data.len() < 12 || &data[..4] != b"RIFF" || &data[8..12] != b"WEBP" {
        return Err("Encoded WebP output has an invalid RIFF header".into());
    }
    let mut iccp_chunk = b"ICCP".to_vec();
    iccp_chunk.extend_from_slice(&(profile.len() as u32).to_le_bytes());
    iccp_chunk.extend_from_slice(profile);
    if profile.len() % 2 != 0 { iccp_chunk.push(0); }

    let mut vp8x_chunk = Vec::new();
    let mut content_offset = 12usize;
    if &data[12..16] == b"VP8X" {
        let first_chunk_size = u32::from_le_bytes(data[16..20].try_into().unwrap()) as usize;
        let first_chunk_end = 20usize.checked_add(first_chunk_size + (first_chunk_size & 1))
            .ok_or_else(|| "WebP VP8X chunk length overflowed".to_string())?;
        if first_chunk_end > data.len() || first_chunk_size < 10 {
            return Err("Encoded WebP output has an invalid VP8X chunk".into());
        }
        vp8x_chunk.extend_from_slice(&data[12..first_chunk_end]);
        // `vp8x_chunk` starts at the four-byte chunk id, so the feature flags
        // byte at the beginning of the VP8X payload is offset eight here.
        vp8x_chunk[8] |= 0x20; // ICCP feature flag.
        content_offset = first_chunk_end;
    } else {
        let decoded = image::load_from_memory(data)
            .map_err(|error| format!("Could not inspect WebP dimensions for ICC embedding: {error}"))?;
        let (width, height) = (decoded.width(), decoded.height());
        if width == 0 || height == 0 || width > 16_777_216 || height > 16_777_216 {
            return Err("WebP dimensions are outside the VP8X range".into());
        }
        let mut payload = vec![0x20, 0, 0, 0]; // ICCP, no alpha/EXIF/XMP.
        let width = width - 1;
        let height = height - 1;
        payload.extend_from_slice(&[
            (width & 0xff) as u8,
            ((width >> 8) & 0xff) as u8,
            ((width >> 16) & 0xff) as u8,
            (height & 0xff) as u8,
            ((height >> 8) & 0xff) as u8,
            ((height >> 16) & 0xff) as u8,
        ]);
        vp8x_chunk.extend_from_slice(b"VP8X");
        vp8x_chunk.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        vp8x_chunk.extend_from_slice(&payload);
    }

    let mut output = data[..12].to_vec();
    output.extend_from_slice(&vp8x_chunk);
    output.extend_from_slice(&iccp_chunk);
    output.extend_from_slice(&data[content_offset..]);
    let riff_size = (output.len() - 8) as u32;
    output[4..8].copy_from_slice(&riff_size.to_le_bytes());
    Ok(output)
}

/// Explicitly enforce the Image workspace's strip-metadata policy after encoding.
///
/// The image encoders used by the application do not provide a portable metadata
/// copy API. This sanitizer therefore removes metadata-bearing container chunks
/// that can be safely removed without touching ICC profile data. Formats without
/// one of these supported metadata containers are emitted by the image encoders
/// without source metadata and are reported as format-dependent by the UI.
pub fn enforce_strip_metadata(output_path: &Path, format: &OutputFormat) -> Result<(), String> {
    let original = fs::read(output_path)
        .map_err(|error| format!("Could not read encoded output for metadata sanitization: {error}"))?;

    let sanitized = match format {
        OutputFormat::Jpeg => strip_jpeg_metadata(&original)?,
        OutputFormat::Png => strip_png_metadata(&original)?,
        OutputFormat::Webp => strip_webp_metadata(&original)?,
        _ => original.clone(),
    };

    if sanitized != original {
        fs::write(output_path, sanitized)
            .map_err(|error| format!("Could not write metadata-sanitized output: {error}"))?;
    }

    Ok(())
}

const JPEG_XMP_PREFIX: &[u8] = b"http://ns.adobe.com/xap/1.0/\0";
const PNG_XMP_KEYWORD: &[u8] = b"XML:com.adobe.xmp";

#[derive(Debug, Default)]
struct PreservedMetadata {
    exif: Option<Vec<u8>>,
    xmp: Option<Vec<u8>>,
    jpeg_iptc_segments: Vec<Vec<u8>>,
    png_iptc_chunks: Vec<Vec<u8>>,
}

/// Preserve source metadata only for the portable JPEG/PNG/WebP carriers that
/// the application can update without introducing a runtime metadata tool.
/// EXIF is normalized for the transformed pixels; thumbnails are discarded by
/// `normalize_exif` rather than copied stale into a resized output.
pub fn preserve_source_metadata(
    input_path: &Path,
    output_path: &Path,
    format: &OutputFormat,
    output_dimensions: (u32, u32),
) -> Result<(), String> {
    let source = read_preserved_metadata(input_path)?;
    let normalized_exif = source
        .exif
        .as_deref()
        .map(|exif| normalize_exif(exif, output_dimensions))
        .transpose()?;

    let original = fs::read(output_path)
        .map_err(|error| format!("Could not read encoded output for metadata preservation: {error}"))?;
    let preserved = match format {
        OutputFormat::Jpeg => preserve_jpeg_metadata(
            &original,
            normalized_exif.as_deref(),
            source.xmp.as_deref(),
            &source.jpeg_iptc_segments,
        )?,
        OutputFormat::Png => preserve_png_metadata(
            &original,
            normalized_exif.as_deref(),
            source.xmp.as_deref(),
            &source.png_iptc_chunks,
        )?,
        OutputFormat::Webp => preserve_webp_metadata(&original, normalized_exif.as_deref(), source.xmp.as_deref())?,
        _ => original,
    };

    if preserved != fs::read(output_path).map_err(|error| format!("Could not re-read encoded output: {error}"))? {
        fs::write(output_path, preserved)
            .map_err(|error| format!("Could not write metadata-preserved output: {error}"))?;
    }
    Ok(())
}

fn read_preserved_metadata(input_path: &Path) -> Result<PreservedMetadata, String> {
    let data = fs::read(input_path)
        .map_err(|error| format!("Could not read source metadata: {error}"))?;
    if data.starts_with(&[0xff, 0xd8]) {
        let jpeg = Jpeg::from_bytes(Bytes::from(data))
            .map_err(|error| format!("Could not parse source JPEG metadata: {error}"))?;
        let xmp = jpeg
            .segments_by_marker(jpeg_markers::APP1)
            .find_map(|segment| segment.contents().strip_prefix(JPEG_XMP_PREFIX).map(|value| value.to_vec()));
        let jpeg_iptc_segments = jpeg
            .segments_by_marker(jpeg_markers::APP13)
            .map(|segment| segment.contents().to_vec())
            .collect();
        return Ok(PreservedMetadata {
            exif: jpeg.exif().map(|value| value.to_vec()),
            xmp,
            jpeg_iptc_segments,
            png_iptc_chunks: Vec::new(),
        });
    }
    if data.starts_with(&[137, 80, 78, 71, 13, 10, 26, 10]) {
        let png = Png::from_bytes(Bytes::from(data))
            .map_err(|error| format!("Could not parse source PNG metadata: {error}"))?;
        let xmp = png.chunks().iter().find_map(extract_png_xmp);
        let png_iptc_chunks = png
            .chunks()
            .iter()
            .filter(|chunk| {
                chunk.kind() == *b"zTXt"
                    && chunk
                        .contents()
                        .split(|byte| *byte == 0)
                        .next()
                        .is_some_and(|keyword| keyword.eq_ignore_ascii_case(b"Raw profile type iptc"))
            })
            .map(|chunk| chunk.contents().to_vec())
            .collect();
        return Ok(PreservedMetadata {
            exif: png.exif().map(|value| value.to_vec()),
            xmp,
            jpeg_iptc_segments: Vec::new(),
            png_iptc_chunks,
        });
    }
    if data.len() >= 12 && &data[..4] == b"RIFF" && &data[8..12] == b"WEBP" {
        let webp = WebP::from_bytes(Bytes::from(data))
            .map_err(|error| format!("Could not parse source WebP metadata: {error}"))?;
        let xmp = webp
            .chunks_by_id(CHUNK_XMP)
            .find_map(|chunk| chunk.content().data().map(|value| value.to_vec()));
        return Ok(PreservedMetadata {
            exif: webp.exif().map(|value| value.to_vec()),
            xmp,
            jpeg_iptc_segments: Vec::new(),
            png_iptc_chunks: Vec::new(),
        });
    }
    Ok(PreservedMetadata::default())
}

fn extract_png_xmp(chunk: &PngChunk) -> Option<Vec<u8>> {
    if chunk.kind() == *b"tEXt" {
        let separator = chunk.contents().iter().position(|byte| *byte == 0)?;
        if &chunk.contents()[..separator] == PNG_XMP_KEYWORD {
            return Some(chunk.contents()[separator + 1..].to_vec());
        }
    }
    if chunk.kind() != *b"iTXt" {
        return None;
    }
    let contents = chunk.contents();
    let keyword_end = contents.iter().position(|byte| *byte == 0)?;
    if &contents[..keyword_end] != PNG_XMP_KEYWORD {
        return None;
    }
    let mut cursor = keyword_end + 1;
    if contents.len() < cursor + 2 || contents[cursor] != 0 || contents[cursor + 1] != 0 {
        return None;
    }
    cursor += 2;
    let language_end = contents[cursor..].iter().position(|byte| *byte == 0)? + cursor;
    cursor = language_end + 1;
    let translated_end = contents[cursor..].iter().position(|byte| *byte == 0)? + cursor;
    Some(contents[translated_end + 1..].to_vec())
}

fn preserve_jpeg_metadata(
    data: &[u8],
    exif: Option<&[u8]>,
    xmp: Option<&[u8]>,
    iptc_segments: &[Vec<u8>],
) -> Result<Vec<u8>, String> {
    let mut jpeg = Jpeg::from_bytes(Bytes::copy_from_slice(data))
        .map_err(|error| format!("Could not parse encoded JPEG metadata: {error}"))?;
    jpeg.set_exif(exif.map(Bytes::copy_from_slice));
    jpeg.segments_mut().retain(|segment| {
        !(segment.marker() == jpeg_markers::APP1 && segment.contents().starts_with(JPEG_XMP_PREFIX))
            && segment.marker() != jpeg_markers::APP13
    });
    let insert_at = jpeg
        .segments()
        .iter()
        .position(|segment| segment.marker() == jpeg_markers::SOS)
        .unwrap_or_else(|| jpeg.segments().len());
    let mut additions = Vec::new();
    if let Some(xmp) = xmp {
        let mut contents = JPEG_XMP_PREFIX.to_vec();
        contents.extend_from_slice(xmp);
        additions.push(JpegSegment::new_with_contents(
            jpeg_markers::APP1,
            Bytes::from(contents),
        ));
    }
    additions.extend(
        iptc_segments
            .iter()
            .cloned()
            .map(|contents| JpegSegment::new_with_contents(jpeg_markers::APP13, Bytes::from(contents))),
    );
    jpeg.segments_mut().splice(insert_at..insert_at, additions);
    Ok(jpeg.encoder().bytes().to_vec())
}

fn preserve_png_metadata(
    data: &[u8],
    exif: Option<&[u8]>,
    xmp: Option<&[u8]>,
    iptc_chunks: &[Vec<u8>],
) -> Result<Vec<u8>, String> {
    let mut png = Png::from_bytes(Bytes::copy_from_slice(data))
        .map_err(|error| format!("Could not parse encoded PNG metadata: {error}"))?;
    png.set_exif(exif.map(Bytes::copy_from_slice));
    png.remove_chunks_by_type(*b"tEXt");
    png.remove_chunks_by_type(*b"zTXt");
    png.remove_chunks_by_type(*b"iTXt");
    if let Some(xmp) = xmp {
        let mut contents = PNG_XMP_KEYWORD.to_vec();
        // keyword terminator, compression flag, compression method,
        // language-tag terminator and translated-keyword terminator.
        contents.extend_from_slice(&[0, 0, 0, 0, 0]);
        contents.extend_from_slice(xmp);
        let insert_at = png
            .chunks()
            .iter()
            .position(|chunk| chunk.kind() == *b"IEND")
            .unwrap_or_else(|| png.chunks().len());
        png.chunks_mut()
            .insert(insert_at, PngChunk::new(*b"iTXt", Bytes::from(contents)));
    }
    if !iptc_chunks.is_empty() {
        let insert_at = png
            .chunks()
            .iter()
            .position(|chunk| chunk.kind() == *b"IEND")
            .unwrap_or_else(|| png.chunks().len());
        let chunks = iptc_chunks
            .iter()
            .cloned()
            .map(|contents| PngChunk::new(*b"zTXt", Bytes::from(contents)));
        png.chunks_mut().splice(insert_at..insert_at, chunks);
    }
    Ok(png.encoder().bytes().to_vec())
}

fn preserve_webp_metadata(data: &[u8], exif: Option<&[u8]>, xmp: Option<&[u8]>) -> Result<Vec<u8>, String> {
    let mut webp = WebP::from_bytes(Bytes::copy_from_slice(data))
        .map_err(|error| format!("Could not parse encoded WebP metadata: {error}"))?;
    webp.set_exif(exif.map(Bytes::copy_from_slice));
    webp.remove_chunks_by_id(CHUNK_XMP);
    if let Some(xmp) = xmp {
        webp.chunks_mut().push(RiffChunk::new(CHUNK_XMP, RiffContent::Data(Bytes::copy_from_slice(xmp))));
    }
    Ok(webp.encoder().bytes().to_vec())
}

fn normalize_exif(exif: &[u8], dimensions: (u32, u32)) -> Result<Vec<u8>, String> {
    let mut normalized = exif.to_vec();
    if normalized.len() < 8 {
        return Err("Source EXIF data is truncated; refusing to preserve it".into());
    }
    let little_endian = match &normalized[..2] {
        b"II" => true,
        b"MM" => false,
        _ => return Err("Source EXIF data has an unsupported byte order".into()),
    };
    if read_u16(&normalized, 2, little_endian)? != 42 {
        return Err("Source EXIF data has an unsupported TIFF header".into());
    }
    let ifd0 = read_u32(&normalized, 4, little_endian)? as usize;
    let count = read_u16(&normalized, ifd0, little_endian)? as usize;
    let entries_end = ifd0
        .checked_add(2)
        .and_then(|value| value.checked_add(count.checked_mul(12)?))
        .ok_or_else(|| "Source EXIF IFD is too large".to_string())?;
    if entries_end + 4 > normalized.len() {
        return Err("Source EXIF IFD is truncated".into());
    }
    for entry in 0..count {
        let offset = ifd0 + 2 + entry * 12;
        let tag = read_u16(&normalized, offset, little_endian)?;
        let value_type = read_u16(&normalized, offset + 2, little_endian)?;
        let value_count = read_u32(&normalized, offset + 4, little_endian)?;
        let value = match tag {
            0x0112 => Some(1u32),
            0x0100 | 0xA002 => Some(dimensions.0),
            0x0101 | 0xA003 => Some(dimensions.1),
            _ => None,
        };
        if let Some(value) = value {
            if value_count != 1 {
                continue;
            }
            match value_type {
                3 if value <= u16::MAX as u32 => write_u16(&mut normalized, offset + 8, value as u16, little_endian)?,
                4 => write_u32(&mut normalized, offset + 8, value, little_endian)?,
                _ => continue,
            }
        }
    }
    // IFD1 is the embedded thumbnail directory. Removing the link avoids
    // carrying a stale thumbnail after resize, crop, orientation or watermarking.
    write_u32(&mut normalized, entries_end, 0, little_endian)?;
    Ok(normalized)
}

fn read_u16(data: &[u8], offset: usize, little_endian: bool) -> Result<u16, String> {
    let bytes = data.get(offset..offset + 2).ok_or_else(|| "EXIF value is truncated".to_string())?;
    Ok(if little_endian { u16::from_le_bytes([bytes[0], bytes[1]]) } else { u16::from_be_bytes([bytes[0], bytes[1]]) })
}

fn read_u32(data: &[u8], offset: usize, little_endian: bool) -> Result<u32, String> {
    let bytes = data.get(offset..offset + 4).ok_or_else(|| "EXIF value is truncated".to_string())?;
    Ok(if little_endian { u32::from_le_bytes(bytes.try_into().unwrap()) } else { u32::from_be_bytes(bytes.try_into().unwrap()) })
}

fn write_u16(data: &mut [u8], offset: usize, value: u16, little_endian: bool) -> Result<(), String> {
    let bytes = data.get_mut(offset..offset + 2).ok_or_else(|| "EXIF value is truncated".to_string())?;
    let encoded = if little_endian { value.to_le_bytes() } else { value.to_be_bytes() };
    bytes.copy_from_slice(&encoded);
    Ok(())
}

fn write_u32(data: &mut [u8], offset: usize, value: u32, little_endian: bool) -> Result<(), String> {
    let bytes = data.get_mut(offset..offset + 4).ok_or_else(|| "EXIF value is truncated".to_string())?;
    let encoded = if little_endian { value.to_le_bytes() } else { value.to_be_bytes() };
    bytes.copy_from_slice(&encoded);
    Ok(())
}

fn strip_jpeg_metadata(data: &[u8]) -> Result<Vec<u8>, String> {
    if data.len() < 2 || data[0..2] != [0xff, 0xd8] {
        return Err("Encoded JPEG output has an invalid SOI marker".into());
    }

    let mut output = data[0..2].to_vec();
    let mut cursor = 2;
    while cursor < data.len() {
        if data[cursor] != 0xff {
            output.extend_from_slice(&data[cursor..]);
            break;
        }

        let marker_start = cursor;
        while cursor < data.len() && data[cursor] == 0xff {
            cursor += 1;
        }
        if cursor >= data.len() {
            return Err("Encoded JPEG output ends inside a marker".into());
        }

        let marker = data[cursor];
        cursor += 1;
        if marker == 0xda {
            output.extend_from_slice(&data[marker_start..]);
            break;
        }
        if marker == 0xd9 {
            output.extend_from_slice(&data[marker_start..cursor]);
            break;
        }
        if marker == 0xd8 || (0xd0..=0xd7).contains(&marker) || marker == 0x01 {
            output.extend_from_slice(&data[marker_start..cursor]);
            continue;
        }
        if cursor + 2 > data.len() {
            return Err("Encoded JPEG output ends inside a segment length".into());
        }

        let segment_length = u16::from_be_bytes([data[cursor], data[cursor + 1]]) as usize;
        if segment_length < 2 || cursor + segment_length > data.len() {
            return Err("Encoded JPEG output contains an invalid segment length".into());
        }

        // APP1 contains EXIF/XMP, APP13 contains IPTC, and COM is descriptive
        // metadata. APP2 is intentionally preserved because it may contain ICC.
        let remove = marker == 0xe1 || marker == 0xed || marker == 0xfe;
        if !remove {
            output.extend_from_slice(&data[marker_start..cursor + segment_length]);
        }
        cursor += segment_length;
    }

    Ok(output)
}

fn strip_png_metadata(data: &[u8]) -> Result<Vec<u8>, String> {
    const PNG_SIGNATURE: [u8; 8] = [137, 80, 78, 71, 13, 10, 26, 10];
    if data.len() < PNG_SIGNATURE.len() || data[..8] != PNG_SIGNATURE {
        return Err("Encoded PNG output has an invalid signature".into());
    }

    let mut output = data[..8].to_vec();
    let mut cursor = 8;
    while cursor < data.len() {
        if cursor + 12 > data.len() {
            return Err("Encoded PNG output ends inside a chunk".into());
        }
        let chunk_length = u32::from_be_bytes(data[cursor..cursor + 4].try_into().unwrap()) as usize;
        let chunk_end = cursor
            .checked_add(12)
            .and_then(|value| value.checked_add(chunk_length))
            .ok_or_else(|| "Encoded PNG chunk length overflowed".to_string())?;
        if chunk_end > data.len() {
            return Err("Encoded PNG output contains an invalid chunk length".into());
        }

        let chunk_type = &data[cursor + 4..cursor + 8];
        let remove = matches!(chunk_type, b"tEXt" | b"zTXt" | b"iTXt" | b"eXIf" | b"tIME");
        if !remove {
            output.extend_from_slice(&data[cursor..chunk_end]);
        }
        cursor = chunk_end;
        if chunk_type == b"IEND" {
            break;
        }
    }

    Ok(output)
}

fn strip_webp_metadata(data: &[u8]) -> Result<Vec<u8>, String> {
    if data.len() < 12 || &data[..4] != b"RIFF" || &data[8..12] != b"WEBP" {
        return Err("Encoded WebP output has an invalid RIFF header".into());
    }

    let mut output = data[..12].to_vec();
    let mut cursor = 12;
    while cursor < data.len() {
        if cursor + 8 > data.len() {
            return Err("Encoded WebP output ends inside a chunk header".into());
        }
        let chunk_size = u32::from_le_bytes(data[cursor + 4..cursor + 8].try_into().unwrap()) as usize;
        let padded_size = chunk_size + (chunk_size & 1);
        let chunk_end = cursor
            .checked_add(8)
            .and_then(|value| value.checked_add(padded_size))
            .ok_or_else(|| "Encoded WebP chunk length overflowed".to_string())?;
        if chunk_end > data.len() {
            return Err("Encoded WebP output contains an invalid chunk length".into());
        }

        let chunk_type = &data[cursor..cursor + 4];
        let remove = chunk_type == b"EXIF" || chunk_type == b"XMP ";
        if !remove {
            output.extend_from_slice(&data[cursor..chunk_end]);
        }
        cursor = chunk_end;
    }

    let riff_size = (output.len() - 8) as u32;
    output[4..8].copy_from_slice(&riff_size.to_le_bytes());
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::{normalize_exif, preserve_png_metadata, read_u16, read_u32, strip_jpeg_metadata, strip_png_metadata, strip_webp_metadata, PNG_XMP_KEYWORD};
    use img_parts::{png::Png, Bytes};

    #[test]
    fn strips_jpeg_exif_iptc_and_comments_but_keeps_icc_app2() {
        let jpeg = [
            0xff, 0xd8,
            0xff, 0xe1, 0x00, 0x06, b'E', b'X', b'I', b'F',
            0xff, 0xed, 0x00, 0x04, b'I', b'P',
            0xff, 0xe2, 0x00, 0x06, b'I', b'C', b'C', b'C',
            0xff, 0xfe, 0x00, 0x04, b'N', b'O',
            0xff, 0xda, 0x00, 0x02, 0x01, 0x02,
        ];
        let sanitized = strip_jpeg_metadata(&jpeg).unwrap();
        assert!(!sanitized.windows(2).any(|window| window == [0xff, 0xe1]));
        assert!(!sanitized.windows(2).any(|window| window == [0xff, 0xed]));
        assert!(sanitized.windows(2).any(|window| window == [0xff, 0xe2]));
        assert!(!sanitized.windows(2).any(|window| window == [0xff, 0xfe]));
    }

    #[test]
    fn strips_png_descriptive_chunks_but_keeps_icc_profile_chunk() {
        let chunk = |kind: &[u8; 4], payload: &[u8]| {
            let mut value = Vec::new();
            value.extend_from_slice(&(payload.len() as u32).to_be_bytes());
            value.extend_from_slice(kind);
            value.extend_from_slice(payload);
            value.extend_from_slice(&[0, 0, 0, 0]);
            value
        };
        let mut png = vec![137, 80, 78, 71, 13, 10, 26, 10];
        png.extend(chunk(b"iTXt", b"description"));
        png.extend(chunk(b"iCCP", b"profile"));
        png.extend(chunk(b"IEND", &[]));
        let sanitized = strip_png_metadata(&png).unwrap();
        assert!(!sanitized.windows(4).any(|window| window == b"iTXt"));
        assert!(sanitized.windows(4).any(|window| window == b"iCCP"));
    }

    #[test]
    fn strips_webp_exif_and_xmp_chunks_and_updates_riff_size() {
        let chunk = |kind: &[u8; 4], payload: &[u8]| {
            let mut value = Vec::new();
            value.extend_from_slice(kind);
            value.extend_from_slice(&(payload.len() as u32).to_le_bytes());
            value.extend_from_slice(payload);
            if payload.len() % 2 != 0 { value.push(0); }
            value
        };
        let mut webp = b"RIFF\0\0\0\0WEBP".to_vec();
        webp.extend(chunk(b"EXIF", b"metadata"));
        webp.extend(chunk(b"VP8 ", b"pixels"));
        let sanitized = strip_webp_metadata(&webp).unwrap();
        assert!(!sanitized.windows(4).any(|window| window == b"EXIF"));
        assert!(sanitized.windows(4).any(|window| window == b"VP8 "));
        assert_eq!(u32::from_le_bytes(sanitized[4..8].try_into().unwrap()) as usize, sanitized.len() - 8);
    }

    #[test]
    fn normalizes_exif_for_transformed_pixels_and_drops_thumbnail_link() {
        let mut exif = vec![0u8; 64];
        exif[0..4].copy_from_slice(b"MM\0*");
        exif[4..8].copy_from_slice(&8u32.to_be_bytes());
        exif[8..10].copy_from_slice(&3u16.to_be_bytes());

        // Orientation = 6 (rotate 90 CW), stored inline as SHORT.
        exif[10..12].copy_from_slice(&0x0112u16.to_be_bytes());
        exif[12..14].copy_from_slice(&3u16.to_be_bytes());
        exif[14..18].copy_from_slice(&1u32.to_be_bytes());
        exif[18..20].copy_from_slice(&6u16.to_be_bytes());

        exif[22..24].copy_from_slice(&0x0100u16.to_be_bytes());
        exif[24..26].copy_from_slice(&4u16.to_be_bytes());
        exif[26..30].copy_from_slice(&1u32.to_be_bytes());
        exif[30..34].copy_from_slice(&640u32.to_be_bytes());

        exif[34..36].copy_from_slice(&0x0101u16.to_be_bytes());
        exif[36..38].copy_from_slice(&4u16.to_be_bytes());
        exif[38..42].copy_from_slice(&1u32.to_be_bytes());
        exif[42..46].copy_from_slice(&480u32.to_be_bytes());
        exif[46..50].copy_from_slice(&48u32.to_be_bytes());

        let normalized = normalize_exif(&exif, (320, 240)).unwrap();
        assert_eq!(read_u16(&normalized, 18, false).unwrap(), 1);
        assert_eq!(read_u32(&normalized, 30, false).unwrap(), 320);
        assert_eq!(read_u32(&normalized, 42, false).unwrap(), 240);
        assert_eq!(read_u32(&normalized, 46, false).unwrap(), 0);
    }

    #[test]
    fn writes_recognizable_uncompressed_png_xmp() {
        let chunk = |kind: &[u8; 4], payload: &[u8]| {
            let mut value = Vec::new();
            value.extend_from_slice(&(payload.len() as u32).to_be_bytes());
            value.extend_from_slice(kind);
            value.extend_from_slice(payload);
            value.extend_from_slice(&crc32fast::hash(&value[4..]).to_be_bytes());
            value
        };
        let mut png = vec![137, 80, 78, 71, 13, 10, 26, 10];
        png.extend(chunk(b"IHDR", &[0; 13]));
        png.extend(chunk(b"IDAT", &[]));
        png.extend(chunk(b"IEND", &[]));
        let encoded = preserve_png_metadata(&png, None, Some(b"<?xpacket?>"), &[]).unwrap();
        let parsed = Png::from_bytes(Bytes::from(encoded)).unwrap();
        let xmp = parsed.chunk_by_type(*b"iTXt").unwrap().contents();
        assert_eq!(&xmp[..17], PNG_XMP_KEYWORD);
        assert_eq!(&xmp[17..22], &[0, 0, 0, 0, 0]);
        assert_eq!(&xmp[22..], b"<?xpacket?>");
    }
}
