use image::{DynamicImage, ImageBuffer};
use lcms2::{CIExyY, CIExyYTRIPLE, Intent, PixelFormat, Profile, ToneCurve, Transform};
use crate::models::conversion::TargetColorSpace;

/// Tạo Display P3 Profile bằng chuẩn toạ độ màu CIE D65
fn create_display_p3_profile() -> Profile {
    let white_point = CIExyY {
        x: 0.3127,
        y: 0.3290,
        Y: 1.0,
    };
    let primaries = CIExyYTRIPLE {
        Red: CIExyY { x: 0.680, y: 0.320, Y: 1.0 },
        Green: CIExyY { x: 0.265, y: 0.690, Y: 1.0 },
        Blue: CIExyY { x: 0.150, y: 0.060, Y: 1.0 },
    };
    let curve = ToneCurve::new(2.2);
    let curves = [&curve, &curve, &curve];
    Profile::new_rgb(&white_point, &primaries, &curves).unwrap_or_else(|_| Profile::new_srgb())
}

/// Tạo Adobe RGB (1998) Profile
fn create_adobe_rgb_profile() -> Profile {
    let white_point = CIExyY {
        x: 0.3127,
        y: 0.3290,
        Y: 1.0,
    };
    let primaries = CIExyYTRIPLE {
        Red: CIExyY { x: 0.6400, y: 0.3300, Y: 1.0 },
        Green: CIExyY { x: 0.2100, y: 0.7100, Y: 1.0 },
        Blue: CIExyY { x: 0.1500, y: 0.0600, Y: 1.0 },
    };
    let curve = ToneCurve::new(2.19921875);
    let curves = [&curve, &curve, &curve];
    Profile::new_rgb(&white_point, &primaries, &curves).unwrap_or_else(|_| Profile::new_srgb())
}

/// Chuyển đổi Color Space cho DynamicImage sử dụng Little-CMS2
pub fn apply_color_transform(
    img: DynamicImage,
    target_space: &TargetColorSpace,
    embedded_icc: Option<&[u8]>,

) -> Result<DynamicImage, String> {
    if *target_space == TargetColorSpace::Original {
        return Ok(img);
    }

    let src_profile = if let Some(icc_data) = embedded_icc {
        Profile::new_icc(icc_data)
            .map_err(|_| "Embedded ICC profile is invalid or unsupported".to_string())?
    } else {
        Profile::new_srgb()
    };

    let dst_profile = match target_space {
        TargetColorSpace::Srgb | TargetColorSpace::Original => Profile::new_srgb(),
        TargetColorSpace::DisplayP3 => create_display_p3_profile(),
        TargetColorSpace::AdobeRgb => create_adobe_rgb_profile(),
    };

    let (width, height) = (img.width(), img.height());

    if *target_space == TargetColorSpace::Srgb && embedded_icc.is_none() {
        return Ok(img);
    }

    match img {
        DynamicImage::ImageRgb8(mut rgb_img) => {
            let transform = Transform::new(
                &src_profile,
                PixelFormat::RGB_8,
                &dst_profile,
                PixelFormat::RGB_8,
                Intent::Perceptual,
            ).map_err(|_| "Could not create the requested ICC color transform".to_string())?;
            transform.transform_in_place(&mut rgb_img);
            Ok(DynamicImage::ImageRgb8(rgb_img))
        }
        DynamicImage::ImageRgba8(rgba_img) => {
            let mut rgb_raw = Vec::with_capacity((width * height * 3) as usize);
            let mut alpha_channel = Vec::with_capacity((width * height) as usize);

            for pixel in rgba_img.pixels() {
                rgb_raw.push(pixel[0]);
                rgb_raw.push(pixel[1]);
                rgb_raw.push(pixel[2]);
                alpha_channel.push(pixel[3]);
            }

            let transform = Transform::new(
                &src_profile,
                PixelFormat::RGB_8,
                &dst_profile,
                PixelFormat::RGB_8,
                Intent::Perceptual,
            ).map_err(|_| "Could not create the requested ICC color transform".to_string())?;
            transform.transform_in_place(&mut rgb_raw);

            let mut output_rgba = Vec::with_capacity((width * height * 4) as usize);
            for i in 0..(width * height) as usize {
                output_rgba.push(rgb_raw[i * 3]);
                output_rgba.push(rgb_raw[i * 3 + 1]);
                output_rgba.push(rgb_raw[i * 3 + 2]);
                output_rgba.push(alpha_channel[i]);
            }

            if let Some(buf) = ImageBuffer::from_raw(width, height, output_rgba) {
                Ok(DynamicImage::ImageRgba8(buf))
            } else {
                Err("Could not rebuild the transformed RGBA image".to_string())
            }
        }
        other => Ok(other),
    }
}

pub fn output_icc_profile(
    target_space: &TargetColorSpace,
    source_icc: Option<&[u8]>,
) -> Result<Option<Vec<u8>>, String> {
    match target_space {
        TargetColorSpace::Original => source_icc
            .map(|bytes| {
                Profile::new_icc(bytes)
                    .map_err(|_| "Embedded ICC profile is invalid or unsupported".to_string())?;
                Ok(bytes.to_vec())
            })
            .transpose(),
        TargetColorSpace::Srgb => Profile::new_srgb()
            .icc()
            .map(Some)
            .map_err(|_| "Could not serialize the sRGB output ICC profile".to_string()),
        TargetColorSpace::DisplayP3 => create_display_p3_profile()
            .icc()
            .map(Some)
            .map_err(|_| "Could not serialize the Display P3 output ICC profile".to_string()),
        TargetColorSpace::AdobeRgb => create_adobe_rgb_profile()
            .icc()
            .map(Some)
            .map_err(|_| "Could not serialize the Adobe RGB output ICC profile".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::{apply_color_transform, output_icc_profile};
    use crate::models::conversion::TargetColorSpace;
    use image::{DynamicImage, Rgba, RgbaImage};

    #[test]
    fn preserve_source_does_not_transform_untagged_pixels() {
        let image = DynamicImage::ImageRgba8(RgbaImage::from_pixel(1, 1, Rgba([20, 40, 60, 128])));
        let transformed = apply_color_transform(image.clone(), &TargetColorSpace::Original, None).unwrap();
        assert_eq!(transformed.to_rgba8().get_pixel(0, 0), image.to_rgba8().get_pixel(0, 0));
        assert!(output_icc_profile(&TargetColorSpace::Original, None).unwrap().is_none());
    }

    #[test]
    fn invalid_embedded_profile_is_rejected_for_a_requested_transform() {
        let image = DynamicImage::new_rgb8(1, 1);
        let error = apply_color_transform(image, &TargetColorSpace::Srgb, Some(b"invalid-icc"))
            .expect_err("invalid ICC must not silently fall back to sRGB");
        assert!(error.contains("invalid or unsupported"));
    }

    #[test]
    fn srgba_output_gets_a_serializable_srgb_profile() {
        let profile = output_icc_profile(&TargetColorSpace::Srgb, None).unwrap().unwrap();
        assert!(profile.len() > 128);
        assert_eq!(&profile[36..40], b"acsp");
    }
}
