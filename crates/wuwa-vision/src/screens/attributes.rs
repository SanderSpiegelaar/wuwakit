use super::{
    echo_bag::{Result, stat, trimmed_text},
    panel::unique,
};
use crate::{
    anchors::{Rect, has_cursor},
    frame::Frame,
    ocr::Ocr,
    screen::{Image, ScreenState, classify},
};
use wuwakit_schema::{GameDataBundle, ResonatorObservation, StatRoll};

#[derive(Debug, PartialEq)]
pub struct Attributes {
    pub observation: ResonatorObservation,
    pub cap: u8,
    pub stats: [StatRoll; 6],
}

pub fn read(frame: &Frame, ocr: &mut Ocr, patch: &GameDataBundle) -> Result<Option<Attributes>> {
    if classify(frame).state != ScreenState::ResonatorAttributes {
        return Ok(None);
    }
    let (width, height) = frame.size();
    let rgb = frame.rgb8();
    let image = Image {
        width,
        height,
        pixels: rgb.as_chunks().0,
    };
    let pixels = image::ImageBuffer::from_raw(width as u32, height as u32, rgb.as_ref())
        .ok_or("invalid RGB frame")?;
    // The Overview tab and its left panel scale with the menu height.
    let scale = |n: usize| (height * n + 1080) / 2160;
    let rect = |l, t, r, b| Rect {
        left: scale(l),
        top: scale(t),
        right: scale(r),
        bottom: scale(b),
    };
    if has_cursor(&image, rect(400, 390, 1125, 1180)) {
        return Ok(None);
    }
    let name = trimmed_text(ocr, &pixels, rect(410, 398, 1100, 480), scale(13), 190)?;
    let Some(role) = unique(
        patch
            .entities
            .resonators
            .iter()
            .filter(|r| r.entity.names.get("en") == Some(&name)),
    ) else {
        return Ok(None);
    };
    let line = trimmed_text(ocr, &pixels, rect(410, 513, 820, 580), scale(12), 85)?;
    let Some((level, cap)) = line
        .strip_prefix("Lv.")
        .and_then(|s| s.split_once('/'))
        .and_then(|(a, b)| Some((a.trim().parse::<u8>().ok()?, b.trim().parse::<u8>().ok()?)))
    else {
        return Ok(None);
    };
    let mut ascension = 0;
    for i in 0..6 {
        let [r, g, b] = image.row(scale(625))[scale(446 + 62 * i)];
        if r > 210 && g > 210 && b > 150 && i == ascension {
            ascension += 1;
        } else if !(80..165).contains(&r) || r.abs_diff(g) > 20 || g.abs_diff(b) > 20 {
            return Ok(None);
        }
    }
    let ascension = ascension as u8;
    let levels = role.levels.iter().filter(|row| row.ascension == ascension);
    let Some(base) = levels.clone().find(|row| row.level == level) else {
        return Ok(None);
    };
    if levels.map(|row| row.level).max() != Some(cap) {
        return Ok(None);
    }
    let mut stats = Vec::with_capacity(6);
    for (i, (label, minimum)) in [
        ("HP", base.base_hp_points.floor()),
        ("ATK", base.base_atk_points.floor()),
        ("DEF", base.base_def_points.floor()),
        ("Energy Regen", base.energy_regen_pct),
        ("Crit. Rate", base.crit_rate_pct),
        ("Crit. DMG", base.crit_dmg_pct),
    ]
    .into_iter()
    .enumerate()
    {
        let y = 731 + 84 * i;
        let value = trimmed_text(
            ocr,
            &pixels,
            rect(860, y - 30, 1124, y + 30),
            scale(12),
            165,
        )?;
        let Some(roll) = stat(label, &value)
            .filter(|roll| roll.value >= minimum && value.ends_with('%') == (i >= 3))
        else {
            return Ok(None);
        };
        stats.push(roll);
    }
    Ok(Some(Attributes {
        observation: ResonatorObservation {
            resonator_id: Some(role.id),
            level: Some(level),
            ascension: Some(ascension),
            ..Default::default()
        },
        cap,
        stats: stats.try_into().unwrap(),
    }))
}
