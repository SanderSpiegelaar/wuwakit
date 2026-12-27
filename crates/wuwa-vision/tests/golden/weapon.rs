use super::{
    ColorEncoding, Frame, Label, Path, PixelFormat, Result, decode, files,
    icons::{ACTIVE, BUNDLE},
    media,
};
use wuwakit_schema::WeaponObservation;
use wuwakit_vision::{ocr::Ocr, screens::weapon::read};

#[test]
fn weapon_panels() -> Result<()> {
    let Some(model) = std::env::var_os("OCR_MODEL") else {
        return Ok(());
    };
    let mut ocr = Ocr::load(
        Path::new(&model),
        "b5f833dfc5d0eb71da397b4efa06ebeee9b431b690a47d6af40d77d8eabc557f",
    )?;
    let mut paths = Vec::new();
    files(
        Path::new("../../fixtures/golden"),
        ".expected.json",
        &mut paths,
    )?;
    let mut count = 0;
    for path in paths {
        let label: Label = serde_json::from_slice(&std::fs::read(&path)?)?;
        if !matches!(label.screen, super::ScreenState::WeaponInventory) {
            continue;
        }
        let png = path.with_extension("").with_extension("png");
        let frame = decode(media(&png)?.ok_or("missing weapon still")?)?;
        let expected = WeaponObservation {
            weapon_id: Some(match label.weapon_name.as_deref().unwrap() {
                "Variation" => 21050024,
                "Fusion Accretion" => 21050084,
                "Cosmic Ripples" => 21050015,
                _ => unreachable!(),
            }),
            level: label.level,
            ascension: label.ascension,
            rank: label.rank,
            equipped_by: Some(label.equipped_by.map(|owner| match owner.as_str() {
                "Denia" => 1211,
                "Verina" => 1503,
                _ => unreachable!(),
            })),
        };
        let actual = read(&frame, &mut ocr, &ACTIVE, &BUNDLE)?;
        assert_eq!(actual, Some(expected.clone()), "{png:?}");
        count += 1;
        if png.ends_with("weapon_4star_r5_equipped.png") {
            let other =
                decode(media(&png.with_file_name("weapon_4star_r5_unequipped.png"))?.unwrap())?;
            let other = other.rgb8();
            let (w, h) = frame.size();
            let rover = decode(media(&png.with_file_name("echo_ocr_flat_vs_pct.png"))?.unwrap())?;
            let rover = rover.rgb8();
            let unknown = WeaponObservation {
                equipped_by: None,
                ..expected
            };
            // Only Rover's intact portrait lacks the badge needed to name the owner.
            for (x, y, right, bottom, source, expected) in [
                (2640, 1140, 2860, 1220, None, None),
                (3112, 256, 3717, 818, Some(&other), None),
                (2640, 550, 3090, 640, Some(&other), None),
                (90, 70, 220, 210, None, None),
                (2652, 1746, 2712, 1806, None, None),
                (2652, 1746, 2712, 1806, Some(&other), None),
                (2652, 1746, 2712, 1806, Some(&rover), Some(unknown)),
            ] {
                let mut pixels = frame.rgb8().into_owned();
                for row in y..bottom {
                    let range = (row * w + x) * 3..(row * w + right) * 3;
                    if let Some(source) = source {
                        pixels[range.clone()].copy_from_slice(&source[range]);
                    } else {
                        pixels[range].fill(0)
                    }
                }
                let changed = Frame::new(
                    w,
                    h,
                    w * 3,
                    PixelFormat::Rgb8,
                    ColorEncoding::Srgb,
                    frame.timestamp(),
                    pixels,
                )?;
                assert_eq!(
                    read(&changed, &mut ocr, &ACTIVE, &BUNDLE)?,
                    expected,
                    "changed region {x},{y}"
                );
            }
        }
    }
    assert_eq!(count, 3);
    Ok(())
}
