use super::portrait;
use crate::{
    anchors::{Rect, has_cursor},
    frame::Frame,
    manifest::Manifest,
    screen::{Image, ScreenState, classify},
};
use wuwakit_schema::ResonatorObservation;

pub fn read(frame: &Frame, manifest: &Manifest) -> Option<ResonatorObservation> {
    if classify(frame).state != ScreenState::ResonatorChain {
        return None;
    }
    let (width, height) = frame.size();
    let rgb = frame.rgb8();
    let image = Image {
        width,
        height,
        pixels: rgb.as_chunks().0,
    };
    let id = portrait::selected(&image, manifest)?;
    let scale = |n: usize| (height * n + 1080) / 2160;
    // From the bottom node to the top, relative to the Chain screen center.
    let mut sequence = 0;
    for (index, (dx, y)) in [
        (-26, 1944),
        (374, 1850),
        (700, 1648),
        (956, 1364),
        (1116, 1024),
        (1170, 560),
    ]
    .into_iter()
    .enumerate()
    {
        let x = (width / 2).checked_add_signed(dx * height as isize / 2160)?;
        let y = scale(y);
        let r = scale(42);
        if x + r > width
            || has_cursor(
                &image,
                Rect {
                    left: x - r,
                    right: x + r,
                    top: y - r,
                    bottom: y + r,
                },
            )
        {
            return None;
        }
        let mut gold = 0;
        let mut grey = 0;
        for row in y - r..y + r {
            for &[red, g, b] in &image.row(row)[x - r..x + r] {
                if red > 175 && g > 150 {
                    gold += usize::from(red.saturating_sub(b) > 25);
                    grey += usize::from(red.abs_diff(b) < 20);
                }
            }
        }
        let majority = 2 * r * r;
        if gold > majority && index == sequence {
            sequence += 1;
        } else if grey <= majority {
            return None;
        }
    }
    Some(ResonatorObservation {
        resonator_id: Some(id),
        resonance_chain: Some(sequence as u8),
        ..Default::default()
    })
}
