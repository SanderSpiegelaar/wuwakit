use super::*;
use wuwakit_schema::EchoObservation;
use wuwakit_vision::{
    ocr::Ocr,
    screens::tuning::{Reading, read},
};

pub(super) fn check(frame: &Frame, label: &Label, path: &Path, ocr: &mut Ocr) -> Result<()> {
    let expected = match label.screen {
        ScreenState::TuneResult => Reading::NewRolls(label.substats.clone().unwrap()),
        _ => Reading::Panel(EchoObservation {
            echo_id: label.echo_name.as_deref().map(icons::id),
            level: label.level,
            main_stat: label.main_stat,
            substats: label.substats.clone(),
            locked: label.locked,
            discarded: label.discarded,
            ..Default::default()
        }),
    };
    let actual = read(frame, ocr, &icons::BUNDLE)?;
    assert_eq!(actual.as_ref(), Some(&expected), "{path:?}");
    let masked = |left, top, right, bottom| {
        let (w, h) = frame.size();
        let mut rgb = frame.rgb8().into_owned();
        for y in top..bottom {
            rgb[(y * w + left) * 3..(y * w + right) * 3].fill(0);
        }
        Frame::new(
            w,
            h,
            w * 3,
            PixelFormat::Rgb8,
            ColorEncoding::Srgb,
            frame.timestamp(),
            rgb,
        )
    };
    if path.ends_with("tune_modal_result.png") {
        assert_eq!(
            read(&masked(950, 1046, 2920, 1114)?, ocr, &icons::BUNDLE)?,
            None
        );
    }
    if path.ends_with("tune_screen_lv0.png") {
        for stars in [3, 4] {
            let short = masked(410, 549 + 85 * (stars + 2) - 34, 1320, 1095)?;
            let mut patch = icons::BUNDLE.clone();
            let tables = &mut patch.echo_tables;
            tables.costs.retain(|c| c.rarity_stars == 5);
            let mut costs = tables.costs[0].clone();
            costs.rarity_stars = stars as u8;
            costs.slot_unlock_levels.truncate(stars);
            tables.costs.push(costs);
            tables
                .main_stats
                .retain(|r| r.rarity_stars == 5 && r.level == 0);
            assert_eq!(read(&short, ocr, &patch)?, None);
            // Give the shorter rarity the same main stat as the captured panel.
            for row in &mut patch.echo_tables.main_stats {
                row.rarity_stars = stars as u8;
            }
            assert_eq!(read(&short, ocr, &patch)?, actual);
            assert_eq!(read(&masked(410, 855, 1320, 925)?, ocr, &patch)?, None);
        }
    }
    if path.ends_with("tune_screen_lv10_after.png") {
        // Place a second level in the preview position beside the current one.
        let (w, h) = frame.size();
        let mut rgb = frame.rgb8().into_owned();
        for y in 398..454 {
            let row = y * w;
            rgb.copy_within((row + 410) * 3..(row + 520) * 3, (row + 570) * 3);
        }
        let preview = Frame::new(
            w,
            h,
            w * 3,
            PixelFormat::Rgb8,
            ColorEncoding::Srgb,
            frame.timestamp(),
            rgb,
        )?;
        assert_eq!(read(&preview, ocr, &icons::BUNDLE)?, None);
    }
    Ok(())
}
