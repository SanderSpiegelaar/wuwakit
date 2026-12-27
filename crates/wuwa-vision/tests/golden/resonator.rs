use super::{
    ColorEncoding, Frame, Label, Path, PixelFormat, Result, decode,
    icons::{ACTIVE, BUNDLE},
    media,
};
use wuwakit_schema::ResonatorObservation;
use wuwakit_vision::{
    ocr::Ocr,
    screens::{attributes, chain},
};

fn still(name: &str) -> Result<Option<(Frame, Label)>> {
    let dir = Path::new("../../fixtures/golden/3840x2160_16x9_sdr");
    let Some(reader) = media(&dir.join(format!("{name}.png")))? else {
        return Ok(None);
    };
    Ok(Some((
        decode(reader)?,
        serde_json::from_slice(&std::fs::read(dir.join(format!("{name}.expected.json")))?)?,
    )))
}

#[test]
fn overview() -> Result<()> {
    let Some(model) = std::env::var_os("OCR_MODEL") else {
        return Ok(());
    };
    let mut ocr = Ocr::load(
        Path::new(&model),
        "b5f833dfc5d0eb71da397b4efa06ebeee9b431b690a47d6af40d77d8eabc557f",
    )?;
    let Some((frame, label)) = still("char_augusta_attributes")? else {
        return Ok(());
    };
    let mut patch = BUNDLE.clone();
    let role = patch
        .entities
        .resonators
        .iter_mut()
        .find(|r| r.id == 1306)
        .unwrap();
    if std::env::var_os("SCANNER_DIST").is_none() {
        role.entity.names.insert("en".into(), "Augusta".into());
        role.levels[0].level = 80;
        role.levels[0].base_hp_points = 9056.2544;
        role.levels[0].ascension = 5;
    }
    assert_eq!(role.entity.names.get("en"), label.resonator.as_ref());
    let a = attributes::read(&frame, &mut ocr, &patch)?.ok_or("missing Attributes")?;
    assert_eq!(
        a.observation,
        ResonatorObservation {
            resonator_id: Some(1306),
            level: label.level,
            ascension: label.ascension,
            ..Default::default()
        }
    );
    assert_eq!(a.cap, 80);
    for (roll, expected) in a.stats.iter().zip(label.stats.unwrap()) {
        assert_eq!(serde_json::to_value(roll.key)?, expected.key);
        assert_eq!(roll.value, expected.value);
    }
    // Hide the leading 1 of 14,753, leaving a plausible 4,753.
    let (w, h) = frame.size();
    let mut rgb = frame.rgb8().into_owned();
    for y in 701..761 {
        rgb[(y * w + 990) * 3..(y * w + 1015) * 3].fill(0);
    }
    let partial = Frame::new(
        w,
        h,
        w * 3,
        PixelFormat::Rgb8,
        ColorEncoding::Srgb,
        frame.timestamp(),
        rgb,
    )?;
    assert_eq!(attributes::read(&partial, &mut ocr, &patch)?, None);
    let role = patch
        .entities
        .resonators
        .iter_mut()
        .find(|r| r.id == 1306)
        .unwrap();
    let mut extra = role.levels[0].clone();
    extra.level = 81;
    extra.ascension = 5;
    role.levels.push(extra);
    assert_eq!(attributes::read(&frame, &mut ocr, &patch)?, None);
    Ok(())
}

#[test]
fn chain_stills() -> Result<()> {
    let Some((s0, augusta)) = still("char_augusta_chain_s0")? else {
        return Ok(());
    };
    let Some((s6, sanhua)) = still("char_sanhua_chain_s6")? else {
        return Ok(());
    };
    for (frame, label) in [(&s0, augusta), (&s6, sanhua)] {
        let id = match label.resonator.as_deref() {
            Some("Augusta") => 1306,
            Some("Sanhua") => 1102,
            _ => unreachable!(),
        };
        let expected = Some(ResonatorObservation {
            resonator_id: Some(id),
            resonance_chain: label.sequence,
            ..Default::default()
        });
        assert_eq!(chain::read(frame, &ACTIVE), expected);
        check_scaled(frame, expected)?;
    }
    let (w, h) = s0.size();
    let active = s6.rgb8();
    // Hide one arm of the highlight, hide the face, add a second highlight, or activate only the second node.
    for (left, top, right, bottom, copy_s6) in [
        (3700, 280, 3780, 370, false),
        (3550, 370, 3675, 500, false),
        (3450, 940, 3790, 1250, true),
        (2240, 1800, 2350, 1900, true),
    ] {
        let mut pixels = s0.rgb8().into_owned();
        for y in top..bottom {
            let range = (y * w + left) * 3..(y * w + right) * 3;
            if copy_s6 {
                pixels[range.clone()].copy_from_slice(&active[range]);
            } else {
                pixels[range].fill(0);
            }
        }
        let changed = Frame::new(
            w,
            h,
            w * 3,
            PixelFormat::Rgb8,
            ColorEncoding::Srgb,
            s0.timestamp(),
            pixels,
        )?;
        assert_eq!(chain::read(&changed, &ACTIVE), None, "region {left},{top}");
        if left == 3450 {
            check_scaled(&changed, None)?;
        }
    }
    Ok(())
}

// Resampled 2160p stills, not native captures.
fn check_scaled(frame: &Frame, expected: Option<ResonatorObservation>) -> Result<()> {
    use image::imageops::{FilterType::*, resize};
    let (w, h) = frame.size();
    let src = image::RgbImage::from_raw(w as u32, h as u32, frame.rgb8().into_owned()).unwrap();
    for height in [1440, 1080] {
        let width = height * 16 / 9;
        for filter in [Nearest, Triangle, CatmullRom, Lanczos3] {
            let rgb = resize(&src, width as u32, height as u32, filter);
            let scaled = Frame::new(
                width,
                height,
                width * 3,
                PixelFormat::Rgb8,
                ColorEncoding::Srgb,
                frame.timestamp(),
                rgb.into_raw(),
            )?;
            assert_eq!(
                chain::read(&scaled, &ACTIVE),
                expected,
                "{height} {filter:?}"
            );
        }
    }
    Ok(())
}
