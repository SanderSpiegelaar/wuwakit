use super::{ColorEncoding, Frame, Label, Path, PixelFormat, Value};
use wuwakit_vision::screen::{Screen, ScreenState, classify};

fn resized(frame: &Frame, width: usize, height: usize) -> Frame {
    let (w, h) = frame.size();
    let rgb = frame.rgb8();
    let mut pixels = Vec::with_capacity(width * height * 3);
    for y in 0..height {
        let row = (2 * y + 1) * h / (2 * height) * w;
        for x in 0..width {
            let offset = (row + (2 * x + 1) * w / (2 * width)) * 3;
            pixels.extend_from_slice(&rgb[offset..offset + 3]);
        }
    }
    Frame::new(
        width,
        height,
        width * 3,
        PixelFormat::Rgb8,
        ColorEncoding::Srgb,
        frame.timestamp(),
        pixels,
    )
    .unwrap()
}

pub(super) fn changed(frame: &Frame, pixels: Vec<u8>) -> super::Result<Frame> {
    let (w, h) = frame.size();
    Ok(Frame::new(
        w,
        h,
        w * 3,
        PixelFormat::Rgb8,
        ColorEncoding::Srgb,
        frame.timestamp(),
        pixels,
    )?)
}

pub(super) fn check(path: &Path, frame: &Frame, label: &Label, raw: &Value, original: &Screen) {
    let expected = format!("{:?}", label.screen);
    let verify = |screen: &Screen, input: &Frame| {
        let size = input.size();
        if path.components().any(|c| c.as_os_str() == "negative") {
            assert!(
                screen.state == ScreenState::Unknown || screen.obstructed,
                "{path:?} {size:?}"
            );
            return;
        }
        assert_eq!(format!("{:?}", screen.state), expected, "{path:?} {size:?}");
        if screen.state == ScreenState::EchoBag {
            assert!(!screen.obstructed, "{path:?} {size:?}");
            let bag = screen
                .bag
                .as_ref()
                .unwrap_or_else(|| panic!("{path:?} {size:?}"));
            super::icons::check(input, bag, label, raw, path);
            if let Some(level) = label.level {
                let level_width = bag.level.right - bag.level.left;
                let panel_width = bag.rarity.right - bag.rarity.left;
                assert_eq!(
                    level_width * 10 > panel_width,
                    level >= 10,
                    "{path:?} {size:?}"
                );
            }
            if let Some(stats) = &label.substats {
                assert_eq!(bag.stats.len(), 2 + stats.len(), "{path:?} {size:?}");
            }
        }
    };
    verify(original, frame);
    for (width, height) in [(1920, 1080), (2560, 1440)] {
        let input = resized(frame, width, height);
        let scaled = classify(&input);
        verify(&scaled, &input);
        assert_eq!(original.obstructed, scaled.obstructed, "{path:?} {height}");
        if let (Some(a), Some(b)) = (&original.bag, &scaled.bag) {
            for (r, s) in a.fields().zip(b.fields()) {
                for (u, v) in [
                    (r.left, s.left),
                    (r.right, s.right),
                    (r.top, s.top),
                    (r.bottom, s.bottom),
                ] {
                    assert!(
                        (u * height / frame.size().1).abs_diff(v) <= height / 100,
                        "{path:?} {height} {r:?} {s:?}"
                    );
                }
            }
        }
    }
}

#[test]
fn obscured_and_conflicting_landmarks() -> super::Result<()> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../fixtures/golden/3840x2160_16x9_sdr/echo_4c_lv25.png");
    let Some(reader) = super::media(&path)? else {
        return Ok(());
    };
    let frame = super::decode(reader)?;
    let (w, h) = frame.size();
    let original = classify(&frame);
    assert!(!original.obstructed);
    let bag = original.bag.unwrap();
    let rgb = frame.rgb8();
    let changed = |pixels| self::changed(&frame, pixels).unwrap();

    // Move the real pointer from below the grid onto the name.
    let mut pixels = rgb.to_vec();
    for y in 0..40 {
        let src = ((2058 + y) * w + 2078) * 3;
        let dst = ((bag.name.top + 15 + y) * w + bag.name.left + 50) * 3;
        pixels[dst..dst + 120].copy_from_slice(&rgb[src..src + 120]);
    }
    let covered = changed(pixels);
    for height in [1080, 1440, 2160] {
        assert!(
            classify(&resized(&covered, height * 16 / 9, height)).obstructed,
            "cursor {height}"
        );
    }

    let mut pixels = rgb.to_vec();
    let last = bag.stats.last().unwrap();
    for y in last.top..last.bottom {
        pixels[(y * w + last.left) * 3..(y * w + last.right) * 3].fill(32);
    }
    assert!(classify(&changed(pixels)).obstructed);

    // A result modal over a visible menu is a transition.
    let modal = path.with_file_name("tune_modal_result.png");
    if let Some(reader) = super::media(&modal)? {
        let mut pixels = super::decode(reader)?.rgb8().to_vec();
        for y in 0..h {
            pixels[y * w * 3..(y * w + h / 8) * 3]
                .copy_from_slice(&rgb[y * w * 3..(y * w + h / 8) * 3]);
        }
        assert_eq!(classify(&changed(pixels)).state, ScreenState::Unknown);
    }

    // A scrolled tab bar moves every tab up.
    let mut pixels = rgb.to_vec();
    for y in h / 8..h * 7 / 8 {
        let (src, dst) = ((y + h * 7 / 100) * w * 3, y * w * 3);
        pixels[dst..dst + h / 8 * 3].copy_from_slice(&rgb[src..src + h / 8 * 3]);
    }
    let scrolled = classify(&changed(pixels));
    assert_eq!(scrolled.state, ScreenState::EchoBag);
    assert!(!scrolled.obstructed);

    let mut pixels = rgb.to_vec();
    for y in h / 4..h / 3 {
        pixels[y * w * 3..(y * w + h / 8) * 3].fill(0);
    }
    assert_eq!(classify(&changed(pixels)).state, ScreenState::Unknown);
    Ok(())
}
