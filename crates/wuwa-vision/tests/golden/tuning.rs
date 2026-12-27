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
    assert_eq!(actual, Some(expected), "{path:?}");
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
