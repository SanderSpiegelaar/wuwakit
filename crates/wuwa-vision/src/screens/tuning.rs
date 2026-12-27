//! Upgrade and Tune show a partial Echo. The modal only shows newly added rolls.
use super::echo_bag::{Pixels, Result, stat, trimmed_text};
use crate::{
    anchors::{Rect, has_cursor},
    frame::Frame,
    ocr::Ocr,
    screen::{Image, ScreenState, classify},
    validate,
};
use wuwakit_schema::{EchoObservation, GameDataBundle, StatRoll};

#[derive(Debug, PartialEq)]
pub enum Reading {
    Panel(EchoObservation),
    NewRolls(Vec<StatRoll>),
}

pub fn read(frame: &Frame, ocr: &mut Ocr, patch: &GameDataBundle) -> Result<Option<Reading>> {
    use ScreenState::*;
    let screen = classify(frame);
    if screen.obstructed || !matches!(screen.state, EchoUpgrade | EchoTune | TuneResult) {
        return Ok(None);
    }
    let (width, height) = frame.size();
    if height < 540 {
        return Ok(None);
    }
    let rgb = frame.rgb8();
    let image = Image {
        width,
        height,
        pixels: rgb.as_chunks().0,
    };
    let pixels = Pixels::from_raw(width as u32, height as u32, &rgb).ok_or("invalid RGB frame")?;
    // Reference units relative to the selected menu tab, or the centered modal title.
    let scale = |v: usize| (v * height + 1080) / 2160;
    let origin = if screen.state == TuneResult {
        width / 2 - scale(1000)
    } else {
        0
    };
    let rect = |left, top, right, bottom| Rect {
        left: origin + scale(left),
        right: origin + scale(right),
        top: scale(top),
        bottom: scale(bottom),
    };
    let line = |ocr: &mut Ocr, l, y, r| {
        trimmed_text(ocr, &pixels, rect(l, y - 34, r, y + 34), scale(14), 175)
    };
    if screen.state == TuneResult {
        if has_cursor(&image, rect(0, 910, 2000, 1480)) {
            return Ok(None);
        }
        let mut rolls = Vec::new();
        for i in 0..5 {
            let y = 966 + i * 114;
            let label = line(ocr, 40, y, 1400)?;
            let value = line(ocr, 1620, y, 1999)?;
            if label.is_empty() && value.is_empty() {
                // A translucent band begins above the text even when the roll is hidden.
                let inside = image.row(scale(y - 38));
                let outside = image.row(scale(y - 50));
                let edge = (1..10).filter(|i| {
                    let x = origin + scale(i * 200);
                    inside[x][0].saturating_sub(outside[x][0]) >= 5
                });
                if edge.count() >= 5 {
                    return Ok(None);
                }
                continue;
            }
            let Some(roll) = stat(&label, &value) else {
                return Ok(None);
            };
            if i != rolls.len() {
                return Ok(None);
            }
            rolls.push(roll);
        }
        return Ok(validate::new_rolls(&rolls, patch).then_some(Reading::NewRolls(rolls)));
    }
    let upgrade = screen.state == EchoUpgrade;
    if has_cursor(&image, rect(400, 280, 1340, 1100)) {
        return Ok(None);
    }
    let name = line(ocr, 406, 330, 970)?;
    let mut echoes = patch
        .entities
        .echoes
        .iter()
        .filter(|e| e.entity.names.get("en") == Some(&name));
    let Some(echo) = echoes.next() else {
        return Ok(None);
    };
    if echoes.next().is_some() {
        return Ok(None);
    }
    let area = |r: Rect| {
        let pixels = image.pixels;
        (r.top..r.bottom).flat_map(move |y| pixels[y * width + r.left..y * width + r.right].iter())
    };
    let level = if upgrade {
        // A preview adds an arrow and a gold future level after the current level.
        if area(rect(525, 401, 800, 451)).any(|p| p[0] > 175) {
            return Ok(None);
        }
        let raw = line(ocr, 410, 428, 525)?;
        let Some(n) = raw.strip_prefix('+').and_then(|n| n.parse::<u8>().ok()) else {
            return Ok(None);
        };
        Some(n)
    } else {
        None
    };
    let main_y = if upgrade { 549 } else { 428 };
    let mut stats = Vec::new();
    let mut open = 0;
    let mut slots = 0;
    for i in 0..7 {
        if i == 1 {
            continue;
        }
        let y = main_y + 85 * i;
        let label = line(ocr, 497, y, 1150)?;

        if i >= 2 {
            // Locked prompts are dimmer than the white stat labels.
            if !area(rect(490, y - 34, 1315, y + 34)).any(|p| p[0] > 110) {
                continue;
            }
            if i != slots + 2 {
                return Ok(None);
            }
            slots += 1;
            if label.is_empty() {
                let dim = ocr
                    .read(&pixels, rect(490, y - 34, 1050, y + 34))?
                    .text
                    .clone();
                if dim == format!("Upgrade to +{} to Tune", (i - 1) * 5) {
                    continue;
                }
            }
            if i != open + 2 {
                return Ok(None);
            }
            open += 1;
            if matches!(label.as_str(), "To be Tuned" | "Activate New Substat") {
                continue;
            }
        }
        let value = line(ocr, 1150, y, 1315)?;
        let Some(roll) = stat(&label, &value) else {
            return Ok(None);
        };
        stats.push(roll);
    }
    let locked = if area(rect(1276, 342, 1282, 346)).all(|p| p[1] > 180) {
        let mut gap = area(rect(1291, 318, 1295, 322));
        if gap.clone().all(|p| p[1] < 80) {
            Some(false)
        } else if gap.all(|p| p[1] > 180) {
            Some(true)
        } else {
            None
        }
    } else {
        None
    };
    let mut heart = area(rect(1079, 318, 1086, 325));
    let discarded = if heart.clone().all(|p| p.iter().all(|&c| c > 220)) {
        Some(false)
    } else if heart.all(|p| p[0] > 200 && p[1] < 120 && p[2] < 120) {
        Some(true)
    } else {
        None
    };
    let observation = EchoObservation {
        echo_id: Some(echo.id),
        level,
        main_stat: Some(stats.remove(0)),
        substats: Some(stats),
        locked,
        discarded,
        ..Default::default()
    };
    Ok(validate::panel(observation, echo.cost, open, slots, patch).map(Reading::Panel))
}
