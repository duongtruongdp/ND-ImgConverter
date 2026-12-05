use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoInfo {
    pub path: String,
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub codec: String,
    pub fps: Option<f64>,
    pub frame_rate_mode: String,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GifOptions {
    pub input_path: String,
    pub in_point: f64,
    pub out_point: f64,
    pub width: u32,
    pub fps: u32,
    pub quality: u8,
    #[serde(default)]
    pub palette_colors: Option<u16>,
    pub output_directory: Option<String>,
    pub output_filename: Option<String>,
    pub render_mode: Option<String>,
    pub source_segments: Option<Vec<GifSourceSegment>>,
    pub canvas: Option<GifCanvasOptions>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GifSourceSegment {
    pub source_id: String,
    pub source_path: String,
    pub source_name: String,
    pub in_point: f64,
    pub out_point: f64,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GifCanvasOptions {
    pub aspect_ratio: String,
    pub custom_aspect_ratio: Option<String>,
    pub width: u32,
    pub height: u32,
    pub scaling_mode: String,
    pub padding_color: String,
}
#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VideoConvertOptions {
    pub input_path: String,
    pub output_format: String,
    pub video_codec: String,
    pub quality: u8,
    pub audio: bool,
    #[serde(default = "default_video_rate_control")]
    pub rate_control: String,
    #[serde(default = "default_video_crf")]
    pub crf: u8,
    #[serde(default)]
    pub bitrate_kbps: Option<u32>,
    #[serde(default = "default_audio_codec")]
    pub audio_codec: String,
    #[serde(default = "default_audio_bitrate")]
    pub audio_bitrate_kbps: u32,
    #[serde(default)]
    pub fast_start: bool,
    #[serde(default)]
    pub max_height: Option<u32>,
    pub output_directory: Option<String>,
    pub force_cfr: bool,
    pub target_fps: Option<f64>,
    pub output_filename: Option<String>,
}
fn default_video_rate_control() -> String { "crf".into() }
fn default_video_crf() -> u8 { 48 }
fn default_audio_codec() -> String { "aac".into() }
fn default_audio_bitrate() -> u32 { 128 }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StillOptions {
    pub input_path: String,
    pub timestamp: f64,
    pub output_format: String,
    pub quality: u8,
    pub output_directory: Option<String>,
}

pub(crate) fn resource_path(relative: &str) -> Option<String> {
    crate::runtime::resource_path(relative)
}

pub(crate) fn tool(name: &str) -> Result<String, String> {
    let kind = match name {
        "ffmpeg" => crate::runtime::BinaryKind::Ffmpeg,
        "ffprobe" => crate::runtime::BinaryKind::Ffprobe,
        "yt-dlp" => crate::runtime::BinaryKind::YtDlp,
        "gallery-dl" => crate::runtime::BinaryKind::GalleryDl,
        "bgutil-pot" => crate::runtime::BinaryKind::BgutilPot,
        _ => return Err(format!("Unknown runtime binary: {name}")),
    };
    crate::runtime::resolve_path(kind)
}
pub fn probe(path: &str) -> Result<VideoInfo, String> {
    let ffprobe = tool("ffprobe")?;
    let out = crate::process::command(ffprobe)
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_name,width,height,duration,avg_frame_rate,r_frame_rate,nb_frames:format=duration",
            "-of",
            "json",
            path,
        ])
        .output()
        .map_err(|e| format!("ffprobe unavailable: {e}"))?;
    if !out.status.success() {
        let detail = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if detail.is_empty() {
            "FFprobe could not read this video".into()
        } else {
            detail
        });
    }
    let root: serde_json::Value = serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
    let s = &root["streams"][0];
    let fps = s["avg_frame_rate"].as_str().and_then(|value| {
        let mut parts = value.split('/');
        let numerator: f64 = parts.next()?.parse().ok()?;
        let denominator: f64 = parts.next()?.parse().ok()?;
        (denominator > 0.0).then_some(numerator / denominator)
    });
    let r_fps = s["r_frame_rate"].as_str().and_then(parse_ratio);
    let frame_rate_mode = match (fps, r_fps) {
        (Some(avg), Some(raw)) if (avg - raw).abs() > 0.01 => "vfr",
        (Some(_), Some(_)) => "cfr",
        _ => "unknown",
    };
    Ok(VideoInfo {
        path: path.into(),
        duration: s["duration"]
            .as_str()
            .and_then(|v| v.parse().ok())
            .or_else(|| s["duration"].as_f64())
            .or_else(|| {
                root["format"]["duration"]
                    .as_str()
                    .and_then(|v| v.parse().ok())
            })
            .or_else(|| root["format"]["duration"].as_f64())
            .unwrap_or(0.0),
        width: s["width"].as_u64().unwrap_or(0) as u32,
        height: s["height"].as_u64().unwrap_or(0) as u32,
        codec: s["codec_name"].as_str().unwrap_or("unknown").into(),
        fps,
        frame_rate_mode: frame_rate_mode.into(),
    })
}

fn parse_ratio(value: &str) -> Option<f64> {
    let mut parts = value.split('/');
    let numerator: f64 = parts.next()?.parse().ok()?;
    let denominator: f64 = parts.next()?.parse().ok()?;
    (denominator > 0.0).then_some(numerator / denominator)
}

pub fn extract_still(options: StillOptions) -> Result<String, String> {
    let input = Path::new(&options.input_path);
    if !input.exists() {
        return Err("Input video not found".into());
    }
    if !options.timestamp.is_finite() || options.timestamp < 0.0 {
        return Err("Invalid frame timestamp".into());
    }
    let format = match options.output_format.as_str() {
        "jpeg" | "jpg" => "jpg",
        "png" => "png",
        "webp" => "webp",
        _ => return Err("Unsupported still format".into()),
    };
    let dir = options
        .output_directory
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| input.parent().unwrap_or(Path::new(".")).to_path_buf());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stem = input
        .file_stem()
        .and_then(|v| v.to_str())
        .unwrap_or("frame");
    let stamp = format!("{:.3}", options.timestamp).replace('.', "_");
    let mut index = 0;
    let output = loop {
        let name = if index == 0 {
            format!("{stem}-frame-{stamp}.{format}")
        } else {
            format!("{stem}-frame-{stamp}-{index}.{format}")
        };
        let candidate = dir.join(name);
        if !candidate.exists() {
            break candidate;
        }
        index += 1;
    };
    let quality = options.quality.clamp(1, 100);
    let ffmpeg = tool("ffmpeg")?;
    let mut command = crate::process::command(ffmpeg);
    command.args([
        "-y",
        "-ss",
        &options.timestamp.to_string(),
        "-i",
        &options.input_path,
        "-frames:v",
        "1",
    ]);
    if format == "jpg" {
        command.args([
            "-q:v",
            &((31 - (quality as u32 * 29 / 100)).max(2)).to_string(),
        ]);
    } else if format == "webp" {
        command.args(["-q:v", &quality.to_string()]);
    }
    let status = command
        .arg(output.to_string_lossy().as_ref())
        .status()
        .map_err(|e| format!("ffmpeg unavailable: {e}"))?;
    if !status.success() {
        return Err("FFmpeg failed to extract the frame".into());
    }
    Ok(output.to_string_lossy().into())
}
#[allow(dead_code)]
pub fn export(options: GifOptions, cancel: Arc<AtomicBool>) -> Result<String, String> {
    export_with_progress(options, cancel, |_| {})
}

pub fn export_with_progress<F>(
    options: GifOptions,
    cancel: Arc<AtomicBool>,
    mut on_progress: F,
) -> Result<String, String>
where
    F: FnMut(f64),
{
    if options.in_point < 0.0
        || options.out_point <= options.in_point
        || options.width == 0
        || options.fps == 0
    {
        return Err("Invalid trim or GIF settings".into());
    }
    // A canvas snapshot also selects the generalized path for a one-source
    // job so explicit aspect/scaling settings are never silently ignored.
    let normalized_render = options.canvas.is_some() && options.source_segments.is_some();
    let cross_source = options.render_mode.as_deref() == Some("cross-source") || normalized_render;
    let input_path = options
        .source_segments
        .as_ref()
        .and_then(|segments| segments.first())
        .map(|segment| segment.source_path.as_str())
        .unwrap_or(options.input_path.as_str());
    let input = Path::new(input_path);
    if !input.exists() {
        return Err("Input video not found".into());
    }
    let dir = options
        .output_directory
        .map(PathBuf::from)
        .unwrap_or_else(|| input.parent().unwrap_or(Path::new(".")).to_path_buf());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stem = input
        .file_stem()
        .and_then(|v| v.to_str())
        .unwrap_or("output");
    let requested_name = options.output_filename.as_deref().unwrap_or("").trim();
    let filename = if requested_name.is_empty() {
        safe_gif_filename(&format!("{stem}.gif"))?
    } else {
        safe_gif_filename(requested_name)?
    };
    let output = next_available_path(&dir, &filename);
    let temporary_output = temporary_path(&output);
    let duration = if cross_source {
        options
            .source_segments
            .as_ref()
            .ok_or("Cross-source GIF is missing source segments")?
            .iter()
            .map(|segment| segment.out_point - segment.in_point)
            .sum()
    } else {
        options.out_point - options.in_point
    };
    let ffmpeg = tool("ffmpeg")?;
    let mut command = crate::process::command(ffmpeg);
    command.args(["-hide_banner", "-nostdin", "-loglevel", "error", "-y"]);
    let filter;
    if cross_source {
        let segments = options.source_segments.as_ref().unwrap();
        filter = cross_source_filter(segments, options.canvas.as_ref().ok_or("Cross-source GIF is missing canvas settings")?, options.fps, options.quality, options.palette_colors)?;
        for segment in segments {
            command.args(["-i", &segment.source_path]);
        }
        command.args(["-filter_complex", &filter, "-map", "[gif]", "-loop", "0", "-f", "gif"]);
    } else {
        filter = format!(
            "fps={},scale=w='min({},iw)':h=-2:force_original_aspect_ratio=decrease:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors={}[p];[s1][p]paletteuse=dither=sierra2_4a",
            options.fps,
            options.width,
            resolve_palette_colors(options.palette_colors, options.quality)?
        );
        command.args([
            "-i",
            &options.input_path,
            "-ss",
            &options.in_point.to_string(),
            "-t",
            &duration.to_string(),
            "-vf",
            &filter,
            "-loop",
            "0",
            "-f",
            "gif",
        ]);
    }
    let mut child = command
        .args(["-progress", "pipe:2", temporary_output.to_str().unwrap_or("output.gif.part")])
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("ffmpeg unavailable: {e}"))?;
    let (progress_sender, progress_receiver) = mpsc::channel();
    if let Some(stderr) = child.stderr.take() {
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().flatten() {
                let _ = progress_sender.send(line);
            }
        });
    }
    on_progress(0.0);
    let mut ffmpeg_errors = Vec::new();
    loop {
        while let Ok(line) = progress_receiver.try_recv() {
            if let Some(progress) = parse_ffmpeg_progress(&line, duration) {
                on_progress(progress);
            } else if !line.trim().is_empty() {
                ffmpeg_errors.push(line);
            }
        }
        if cancel.load(Ordering::SeqCst) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = std::fs::remove_file(&temporary_output);
            return Err("GIF rendering cancelled".into());
        }
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) if status.success() => break,
            Some(_) => {
                let _ = std::fs::remove_file(&temporary_output);
                return Err(if ffmpeg_errors.is_empty() { "FFmpeg failed to export GIF".into() } else { format!("FFmpeg failed to export GIF: {}", ffmpeg_errors.join("; ")) });
            }
            None => std::thread::sleep(std::time::Duration::from_millis(80)),
        }
    }
    on_progress(1.0);
    std::fs::rename(&temporary_output, &output).map_err(|e| {
        let _ = std::fs::remove_file(&temporary_output);
        format!("Could not finalize GIF output: {e}")
    })?;
    Ok(output.to_string_lossy().into())
}

fn parse_ffmpeg_progress(line: &str, duration: f64) -> Option<f64> {
    let raw = line
        .strip_prefix("out_time_us=")
        .or_else(|| line.strip_prefix("out_time_ms="))?;
    let value = raw.parse::<f64>().ok()?;
    let seconds = if line.starts_with("out_time_us=") {
        value / 1_000_000.0
    } else {
        value / 1_000_000.0
    };
    Some((seconds / duration.max(0.001)).clamp(0.0, 1.0))
}

fn cross_source_filter(
    segments: &[GifSourceSegment],
    canvas: &GifCanvasOptions,
    fps: u32,
    quality: u8,
    palette_colors: Option<u16>,
) -> Result<String, String> {
    if segments.is_empty() {
        return Err("Cross-source GIF needs at least one source segment".into());
    }
    if canvas.width < 16 || canvas.height < 16 || canvas.width > 4096 || canvas.height > 4096 {
        return Err("Canvas dimensions must be between 16 and 4096 pixels".into());
    }
    if !matches!(canvas.scaling_mode.as_str(), "fit" | "fill" | "stretch") {
        return Err("Unsupported canvas scaling mode".into());
    }
    if canvas.aspect_ratio.trim().is_empty()
        || (canvas.aspect_ratio == "custom" && canvas.custom_aspect_ratio.as_deref().unwrap_or("").trim().is_empty())
    {
        return Err("Cross-source GIF is missing a valid aspect ratio".into());
    }
    let padding = parse_padding_color(&canvas.padding_color)?;
    let mut filters = Vec::with_capacity(segments.len() + 2);
    let mut concat_inputs = String::new();
    for (index, segment) in segments.iter().enumerate() {
        if !segment.in_point.is_finite()
            || !segment.out_point.is_finite()
            || segment.in_point < 0.0
            || segment.out_point <= segment.in_point
        {
            let label = if segment.source_name.is_empty() { &segment.source_id } else { &segment.source_name };
            return Err(format!("Invalid range for source {label}"));
        }
        let input = format!("[{index}:v]");
        let label = format!("seg{index}");
        let normalize = match canvas.scaling_mode.as_str() {
            "fit" => format!(
                "scale={}:{}:force_original_aspect_ratio=decrease:flags=lanczos,pad={}:{}:(ow-iw)/2:(oh-ih)/2:color={padding}",
                canvas.width, canvas.height, canvas.width, canvas.height
            ),
            "fill" => format!(
                "scale={}:{}:force_original_aspect_ratio=increase:flags=lanczos,crop={}:{}",
                canvas.width, canvas.height, canvas.width, canvas.height
            ),
            "stretch" => format!("scale={}:{}:flags=lanczos", canvas.width, canvas.height),
            _ => unreachable!(),
        };
        filters.push(format!(
            "{input}trim=start={}:end={},setpts=PTS-STARTPTS,setsar=1,{normalize},setsar=1,fps={fps},format=rgb24[{label}]",
            segment.in_point, segment.out_point
        ));
        concat_inputs.push_str(&format!("[{label}]"));
    }
    filters.push(format!(
        "{concat_inputs}concat=n={}:v=1:a=0,fps={fps},split[palette_source][gif_source]",
        segments.len()
    ));
    filters.push(format!(
        "[palette_source]palettegen=max_colors={}[palette]",
        resolve_palette_colors(palette_colors, quality)?
    ));
    filters.push(format!(
        "[gif_source][palette]paletteuse=dither=sierra2_4a[gif]"
    ));
    Ok(filters.join(";"))
}

fn parse_padding_color(value: &str) -> Result<String, String> {
    let trimmed = value.trim();
    let hex = trimmed.strip_prefix('#').unwrap_or(trimmed);
    if hex.len() != 6 || !hex.chars().all(|character| character.is_ascii_hexdigit()) {
        return Err("Padding color must be a six-digit hex color".into());
    }
    Ok(format!("0x{hex}"))
}

fn gif_palette_colors(quality: u8) -> u32 {
    let normalized = quality.min(100) as f64;
    (16.0 * 2.0_f64.powf(normalized / 25.0)).round().clamp(16.0, 256.0) as u32
}

fn resolve_palette_colors(requested: Option<u16>, quality: u8) -> Result<u32, String> {
    let colors = requested.map(u32::from).unwrap_or_else(|| gif_palette_colors(quality));
    if !(2..=256).contains(&colors) {
        return Err("GIF palette colors must be between 2 and 256".into());
    }
    Ok(colors)
}

fn safe_gif_filename(filename: &str) -> Result<String, String> {
    if filename.is_empty()
        || filename == "."
        || filename == ".."
        || filename.ends_with(' ')
        || filename.ends_with('.')
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains("..")
        || filename.chars().any(|character| {
            character.is_control() || matches!(character, '<' | '>' | ':' | '"' | '|' | '?' | '*')
        })
    {
        return Err("GIF filename must be a simple file name".into());
    }
    let filename = if filename.to_ascii_lowercase().ends_with(".gif") {
        filename.to_string()
    } else {
        format!("{filename}.gif")
    };
    Ok(filename)
}

fn next_available_path(directory: &Path, filename: &str) -> PathBuf {
    let candidate = directory.join(filename);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(filename)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("output");
    let extension = Path::new(filename)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("gif");
    (1..)
        .map(|index| directory.join(format!("{stem}-{index}.{extension}")))
        .find(|path| !path.exists())
        .unwrap_or(candidate)
}

fn temporary_path(output: &Path) -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or_default();
    output.with_file_name(format!(
        ".{}.part-{}-{stamp}",
        output
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("output.gif"),
        std::process::id()
    ))
}

#[cfg(test)]
mod tests {
    use super::{
        convert, export, export_with_progress, gif_palette_colors, next_available_path, resolve_palette_colors,
        safe_gif_filename, tool, validate_video_options, GifOptions, VideoConvertOptions,
    };
    use std::path::Path;
    use std::process::Command;
    use std::sync::atomic::AtomicBool;
    use std::sync::Arc;

    #[test]
    fn accepts_simple_gif_names_and_adds_extension() {
        assert_eq!(safe_gif_filename("clip-001").unwrap(), "clip-001.gif");
        assert_eq!(safe_gif_filename("clip.GIF").unwrap(), "clip.GIF");
    }

    #[test]
    fn gif_quality_maps_to_the_shared_palette_contract() {
        assert_eq!(gif_palette_colors(0), 16);
        assert_eq!(gif_palette_colors(25), 32);
        assert_eq!(gif_palette_colors(50), 64);
        assert_eq!(gif_palette_colors(75), 128);
        assert_eq!(gif_palette_colors(100), 256);
        assert_eq!(gif_palette_colors(255), 256);
    }

    #[test]
    fn explicit_gif_palette_colors_are_bounded() {
        assert_eq!(resolve_palette_colors(Some(128), 80).unwrap(), 128);
        assert_eq!(resolve_palette_colors(Some(256), 80).unwrap(), 256);
        assert!(resolve_palette_colors(Some(257), 80).is_err());
    }

    #[test]
    fn rejects_incompatible_video_preset_options() {
        let base = VideoConvertOptions {
            input_path: "input.mov".into(),
            output_format: "mov".into(),
            video_codec: "prores-422-hq".into(),
            quality: 80,
            audio: true,
            rate_control: "crf".into(),
            crf: 23,
            bitrate_kbps: None,
            audio_codec: "pcm_s24le".into(),
            audio_bitrate_kbps: 0,
            fast_start: false,
            max_height: None,
            output_directory: None,
            force_cfr: false,
            target_fps: None,
            output_filename: None,
        };
        assert!(validate_video_options(&base).is_ok());
        assert!(validate_video_options(&VideoConvertOptions { output_format: "mp4".into(), ..base.clone() }).is_err());
        assert!(validate_video_options(&VideoConvertOptions { video_codec: "h264".into(), audio_codec: "pcm_s24le".into(), ..base }).is_err());
    }

    #[test]
    fn rejects_path_traversal_in_gif_names() {
        assert!(safe_gif_filename("../clip.gif").is_err());
        assert!(safe_gif_filename("nested/clip.gif").is_err());
    }

    #[test]
    fn chooses_a_collision_safe_path() {
        let directory = std::env::temp_dir().join(format!("nd-gif-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();
        std::fs::write(directory.join("clip.gif"), b"existing").unwrap();
        assert_eq!(
            next_available_path(&directory, "clip.gif")
                .file_name()
                .unwrap(),
            "clip-1.gif"
        );
        let _ = std::fs::remove_dir_all(directory);
    }

    #[test]
    fn renders_multiple_gifs_from_multiple_sources_and_cleans_cancelled_output() {
        let Ok(ffmpeg) = tool("ffmpeg") else {
            eprintln!("skipping FFmpeg fixture test: FFmpeg is unavailable");
            return;
        };
        let Ok(ffprobe) = tool("ffprobe") else {
            eprintln!("skipping FFmpeg fixture test: FFprobe is unavailable");
            return;
        };
        let directory =
            std::env::temp_dir().join(format!("nd-gif-fixture-{}-é", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();
        let inputs = [
            ("fixture source A 你好.mp4", "testsrc=size=160x90:rate=24"),
            ("fixture source B.mp4", "testsrc=size=128x72:rate=30"),
            ("fixture source C.mp4", "testsrc=size=72x128:rate=15"),
        ]
        .into_iter()
        .map(|(name, source)| {
            let input = directory.join(name);
            let generated = crate::process::command(&ffmpeg)
                .args([
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    source,
                    "-t",
                    "3",
                    "-pix_fmt",
                    "yuv420p",
                    input.to_str().unwrap(),
                ])
                .status()
                .unwrap();
            assert!(generated.success(), "fixture video generation failed");
            input
        })
        .collect::<Vec<_>>();

        let cancel = Arc::new(AtomicBool::new(false));
        let jobs = [
            (&inputs[0], "source_a_001.gif", 0.2, 1.1, 80, 10),
            (&inputs[1], "source_b_001.gif", 0.8, 2.0, 96, 12),
            (&inputs[2], "source_c_001.gif", 1.2, 1.8, 80, 8),
        ];
        let mut outputs = Vec::new();
        let mut progress_samples = Vec::new();
        for (index, (input, name, in_point, out_point, width, fps)) in jobs.into_iter().enumerate() {
            let options = GifOptions {
                input_path: input.to_string_lossy().into_owned(),
                in_point,
                out_point,
                width,
                fps,
                quality: 80,
                palette_colors: None,
                output_directory: Some(directory.to_string_lossy().into_owned()),
                output_filename: Some(name.into()),
                render_mode: None,
                source_segments: None,
                canvas: None,
            };
            let output = if index == 0 {
                export_with_progress(options, cancel.clone(), |progress| {
                    progress_samples.push(progress)
                })
            } else {
                export(options, cancel.clone())
            }
            .unwrap();
            let bytes = std::fs::read(&output).unwrap();
            assert!(bytes.starts_with(b"GIF8"), "output is not a GIF: {output}");
            let expected_width = super::probe(input.to_str().unwrap()).unwrap().width.min(width);
            let probe = crate::process::command(&ffprobe)
                .args([
                    "-v",
                    "error",
                    "-show_entries",
                    "stream=width:format=duration",
                    "-of",
                    "json",
                    &output,
                ])
                .output()
                .unwrap();
            assert!(probe.status.success(), "FFprobe rejected output: {output}");
            let metadata: serde_json::Value = serde_json::from_slice(&probe.stdout).unwrap();
            assert_eq!(metadata["streams"][0]["width"].as_u64(), Some(expected_width as u64));
            let duration = metadata["format"]["duration"]
                .as_str()
                .and_then(|value| value.parse::<f64>().ok())
                .unwrap_or(0.0);
            assert!(
                duration >= (out_point - in_point) - 0.2
                    && duration <= (out_point - in_point) + 0.2
            );
            outputs.push(output);
        }
        assert_eq!(outputs.len(), 3);
        assert_eq!(progress_samples.first().copied(), Some(0.0));
        assert_eq!(progress_samples.last().copied(), Some(1.0));
        assert!(progress_samples.windows(2).all(|pair| pair[0] <= pair[1]));
        assert!(outputs.iter().all(|output| Path::new(output).exists()));
        assert!(!std::fs::read_dir(&directory).unwrap().any(|entry| {
            entry
                .unwrap()
                .file_name()
                .to_string_lossy()
                .ends_with(".gif.part")
        }));

        let explicit_canvas = export(
            GifOptions {
                input_path: inputs[2].to_string_lossy().into_owned(),
                in_point: 0.0,
                out_point: 1.0,
                width: 160,
                fps: 10,
                quality: 80,
                palette_colors: None,
                output_directory: Some(directory.to_string_lossy().into_owned()),
                output_filename: Some("single-explicit-canvas.gif".into()),
                render_mode: Some("cross-source".into()),
                source_segments: Some(vec![super::GifSourceSegment {
                    source_id: "c".into(),
                    source_path: inputs[2].to_string_lossy().into_owned(),
                    source_name: "fixture source C".into(),
                    in_point: 0.0,
                    out_point: 1.0,
                }]),
                canvas: Some(super::GifCanvasOptions {
                    aspect_ratio: "16:9".into(),
                    custom_aspect_ratio: None,
                    width: 160,
                    height: 90,
                    scaling_mode: "fit".into(),
                    padding_color: "#000000".into(),
                }),
            },
            cancel.clone(),
        )
        .unwrap();
        let explicit_probe = crate::process::command(&ffprobe)
            .args(["-v", "error", "-show_entries", "stream=width,height", "-of", "json", &explicit_canvas])
            .output()
            .unwrap();
        assert!(explicit_probe.status.success());
        let explicit_metadata: serde_json::Value = serde_json::from_slice(&explicit_probe.stdout).unwrap();
        assert_eq!(explicit_metadata["streams"][0]["width"].as_u64(), Some(160));
        assert_eq!(explicit_metadata["streams"][0]["height"].as_u64(), Some(90));

        let combined_segments = vec![
            super::GifSourceSegment { source_id: "a".into(), source_path: inputs[0].to_string_lossy().into_owned(), source_name: "fixture source A".into(), in_point: 0.5, out_point: 2.5 },
            super::GifSourceSegment { source_id: "b".into(), source_path: inputs[1].to_string_lossy().into_owned(), source_name: "fixture source B".into(), in_point: 0.2, out_point: 1.8 },
            super::GifSourceSegment { source_id: "c".into(), source_path: inputs[2].to_string_lossy().into_owned(), source_name: "fixture source C".into(), in_point: 0.0, out_point: 0.8 },
        ];
        for (mode, name) in [("fit", "combined-fit.gif"), ("fill", "combined-fill.gif"), ("stretch", "combined-stretch.gif")] {
            let combined = export(
                GifOptions {
                    input_path: inputs[0].to_string_lossy().into_owned(),
                    in_point: 0.0,
                    out_point: 4.4,
                    width: 160,
                    fps: 10,
                    quality: 80,
                    palette_colors: None,
                    output_directory: Some(directory.to_string_lossy().into_owned()),
                    output_filename: Some(name.into()),
                    render_mode: Some("cross-source".into()),
                    source_segments: Some(combined_segments.clone()),
                    canvas: Some(super::GifCanvasOptions { aspect_ratio: "1:1".into(), custom_aspect_ratio: None, width: 160, height: 160, scaling_mode: mode.into(), padding_color: "#101010".into() }),
                },
                Arc::new(AtomicBool::new(false)),
            ).unwrap();
            assert!(std::fs::read(&combined).unwrap().starts_with(b"GIF8"));
            let probe = crate::process::command(&ffprobe).args(["-v", "error", "-show_entries", "stream=width,height:format=duration", "-of", "json", &combined]).output().unwrap();
            assert!(probe.status.success());
            let metadata: serde_json::Value = serde_json::from_slice(&probe.stdout).unwrap();
            assert_eq!(metadata["streams"][0]["width"].as_u64(), Some(160));
            assert_eq!(metadata["streams"][0]["height"].as_u64(), Some(160));
            let duration = metadata["format"]["duration"].as_str().and_then(|value| value.parse::<f64>().ok()).unwrap_or(0.0);
            assert!((duration - 4.4).abs() <= 0.35, "unexpected combined duration: {duration}");
        }

        let input = &inputs[0];
        std::fs::write(directory.join("clip one.gif"), b"existing").unwrap();
        let collision = export(
            GifOptions {
                input_path: input.to_string_lossy().into_owned(),
                in_point: 0.2,
                out_point: 1.1,
                width: 80,
                fps: 10,
                quality: 80,
                palette_colors: None,
                output_directory: Some(directory.to_string_lossy().into_owned()),
                output_filename: Some("clip one.gif".into()),
                render_mode: None,
                source_segments: None,
                canvas: None,
            },
            cancel.clone(),
        )
        .unwrap();
        assert!(collision.ends_with("clip one-1.gif"));

        let missing = export(
            GifOptions {
                input_path: directory.join("missing.mp4").to_string_lossy().into_owned(),
                in_point: 0.0,
                out_point: 1.0,
                width: 80,
                fps: 10,
                quality: 80,
                palette_colors: None,
                output_directory: Some(directory.to_string_lossy().into_owned()),
                output_filename: Some("failed.gif".into()),
                render_mode: None,
                source_segments: None,
                canvas: None,
            },
            cancel.clone(),
        );
        assert!(missing.is_err());
        assert!(outputs.iter().all(|output| Path::new(output).exists()));

        cancel.store(true, std::sync::atomic::Ordering::SeqCst);
        let cancelled = export(
            GifOptions {
                input_path: input.to_string_lossy().into_owned(),
                in_point: 0.0,
                out_point: 2.0,
                width: 80,
                fps: 10,
                quality: 80,
                palette_colors: None,
                output_directory: Some(directory.to_string_lossy().into_owned()),
                output_filename: Some("cancelled.gif".into()),
                render_mode: None,
                source_segments: None,
                canvas: None,
            },
            cancel,
        );
        assert!(cancelled.unwrap_err().contains("cancelled"));
        assert!(!directory.join("cancelled.gif").exists());
        assert!(!std::fs::read_dir(&directory).unwrap().any(|entry| entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .contains("cancelled.gif.part")));
        let _ = std::fs::remove_dir_all(directory);
    }

    #[test]
    fn converts_approved_video_presets_to_probeable_outputs() {
        let Ok(ffmpeg) = tool("ffmpeg") else { return };
        let Ok(ffprobe) = tool("ffprobe") else { return };
        let directory = std::env::temp_dir().join(format!("nd-video-presets-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();
        let input = directory.join("fixture.mp4");
        let generated = crate::process::command(&ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=24", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", input.to_str().unwrap()])
            .status()
            .unwrap();
        assert!(generated.success());
        let presets = [
            ("web.mp4", "mp4", "h264", "aac", 23, "aac"),
            ("hd.mp4", "mp4", "h264", "aac", 18, "aac"),
            ("prores.mov", "mov", "prores-422-hq", "pcm_s24le", 0, "pcm_s24le"),
        ];
        for (filename, format, codec, audio_codec, crf, expected_audio) in presets {
            let output = convert(VideoConvertOptions {
                input_path: input.to_string_lossy().into_owned(),
                output_format: format.into(),
                video_codec: codec.into(),
                quality: 80,
                audio: true,
                rate_control: "crf".into(),
                crf,
                bitrate_kbps: None,
                audio_codec: audio_codec.into(),
                audio_bitrate_kbps: if codec == "prores-422-hq" { 0 } else if filename == "hd.mp4" { 192 } else { 128 },
                fast_start: format == "mp4",
                max_height: if codec == "prores-422-hq" { None } else { Some(1080) },
                output_directory: Some(directory.to_string_lossy().into_owned()),
                force_cfr: false,
                target_fps: None,
                output_filename: Some(filename.into()),
            }).unwrap();
            assert!(Path::new(&output).is_file());
            let probe = crate::process::command(&ffprobe)
                .args(["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,bits_per_sample:format=format_name", "-of", "json", &output])
                .output()
                .unwrap();
            assert!(probe.status.success());
            let metadata: serde_json::Value = serde_json::from_slice(&probe.stdout).unwrap();
            let streams = metadata["streams"].as_array().unwrap();
            let video = streams.iter().find(|stream| stream["codec_type"] == "video").unwrap();
            let audio = streams.iter().find(|stream| stream["codec_type"] == "audio").unwrap();
            assert_eq!(video["width"].as_u64(), Some(320));
            assert_eq!(video["height"].as_u64(), Some(180));
            assert_eq!(audio["codec_name"].as_str(), Some(expected_audio));
            if codec == "prores-422-hq" { assert_eq!(audio["bits_per_sample"].as_u64(), Some(24)); }
        }
        let _ = std::fs::remove_dir_all(directory);
    }
}

pub fn convert(options: VideoConvertOptions) -> Result<String, String> {
    let input = Path::new(&options.input_path);
    if !input.exists() {
        return Err("Input video not found".into());
    }
    let dir = options
        .output_directory
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| input.parent().unwrap_or(Path::new(".")).to_path_buf());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stem = input
        .file_stem()
        .and_then(|v| v.to_str())
        .unwrap_or("output");
    let filename = options
        .output_filename
        .clone()
        .unwrap_or_else(|| format!("{stem}.{}", options.output_format));
    let output = dir.join(filename);
    let codec = match options.video_codec.as_str() {
        "h264" => "libx264",
        "h265" => "libx265",
        "prores-422-hq" => "prores_ks",
        "vp8" => "libvpx",
        "vp9" => "libvpx-vp9",
        "av1" => "libaom-av1",
        _ => return Err("Unsupported video codec".into()),
    };
    validate_video_options(&options)?;
    let mut args = vec![
        "-y".into(),
        "-i".into(),
        options.input_path,
        "-c:v".into(),
        codec.into(),
    ];
    if options.video_codec == "prores-422-hq" {
        args.extend(["-profile:v".into(), "3".into()]);
    } else if options.rate_control == "bitrate" {
        let bitrate = options.bitrate_kbps.filter(|value| *value > 0).ok_or("A positive video bitrate is required")?;
        args.extend(["-b:v".into(), format!("{bitrate}k")]);
    } else if options.rate_control == "crf" {
        args.extend(["-crf".into(), options.crf.min(51).to_string()]);
    } else {
        return Err("Unsupported video rate-control mode".into());
    }
    if let Some(max_height) = options.max_height.filter(|value| *value >= 16) {
        args.extend(["-vf".into(), format!("scale=w=-2:h='min({max_height},ih)'")]);
    }
    if options.fast_start {
        args.extend(["-movflags".into(), "+faststart".into()]);
    }
    if options.output_format == "webm" {
        args.extend(["-deadline".into(), "good".into()]);
    }
    if options.force_cfr {
        let fps = options
            .target_fps
            .filter(|value| value.is_finite() && *value > 0.0)
            .ok_or("A valid target FPS is required for CFR conversion")?;
        args.extend([
            "-r".into(),
            fps.to_string(),
            "-fps_mode".into(),
            "cfr".into(),
        ]);
    }
    if options.audio {
        args.extend([
            "-c:a".into(),
            if options.video_codec == "prores-422-hq" {
                "pcm_s24le".into()
            } else if options.output_format == "webm" {
                "libopus".into()
            } else {
                "aac".into()
            },
        ]);
        if options.video_codec != "prores-422-hq" && options.audio_codec == "aac" {
            args.extend(["-b:a".into(), format!("{}k", options.audio_bitrate_kbps.max(1))]);
        }
    } else {
        args.push("-an".into());
    }
    if options.output_filename.is_some() && output.exists() {
        return Err(format!("Output already exists: {}", output.display()));
    }
    args.push(output.to_string_lossy().into());
    let ffmpeg = tool("ffmpeg")?;
    let status = crate::process::command(ffmpeg)
        .args(args)
        .status()
        .map_err(|e| format!("ffmpeg unavailable: {e}"))?;
    if !status.success() {
        return Err("FFmpeg failed to convert the video".into());
    }
    let metadata = std::fs::metadata(&output)
        .map_err(|error| format!("FFmpeg reported success but output could not be inspected: {error}"))?;
    if !metadata.is_file() || metadata.len() == 0 {
        return Err(format!("FFmpeg reported success but output was not created: {}", output.display()));
    }
    Ok(output.to_string_lossy().into())
}

fn validate_video_options(options: &VideoConvertOptions) -> Result<(), String> {
    if options.video_codec == "prores-422-hq" && options.output_format != "mov" {
        return Err("ProRes 422 HQ requires a MOV container".into());
    }
    if options.video_codec == "prores-422-hq" && options.rate_control != "crf" {
        return Err("ProRes 422 HQ does not support bitrate rate control".into());
    }
    if !matches!(options.audio_codec.as_str(), "aac" | "pcm_s24le") {
        return Err("Unsupported audio codec".into());
    }
    if options.audio_codec == "pcm_s24le" && options.video_codec != "prores-422-hq" {
        return Err("24-bit PCM audio is reserved for the ProRes preset".into());
    }
    if options.fast_start && options.output_format != "mp4" {
        return Err("Fast Start requires an MP4 container".into());
    }
    if options.rate_control == "bitrate" && options.bitrate_kbps.unwrap_or(0) == 0 {
        return Err("A positive video bitrate is required".into());
    }
    if !matches!(options.rate_control.as_str(), "crf" | "bitrate") {
        return Err("Unsupported video rate-control mode".into());
    }
    Ok(())
}
