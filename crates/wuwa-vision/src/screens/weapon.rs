//! English weapon inventory. Defer partial and inconsistent panels.
use super::panel::{owner, title, unique};
use crate::{
    anchors::{Rect, has_cursor, ribbon},
    frame::Frame,
    hash::icon_hash,
    icons::Panel,
    manifest::Manifest,
    ocr::Ocr,
    screen::{Image, ScreenState, classify},
};
use image::{Rgba, RgbaImage};
use std::error::Error;
use wuwakit_schema::{GameDataBundle, WeaponObservation, manifest::EntityKind};

pub fn read(
    frame: &Frame,
    ocr: &mut Ocr,
    manifest: &Manifest,
    patch: &GameDataBundle,
) -> Result<Option<WeaponObservation>, Box<dyn Error>> {
    let screen = classify(frame);
    if screen.state != ScreenState::WeaponInventory
        || screen.obstructed
        || manifest.data().game_version != patch.patch
    {
        return Ok(None);
    }
    let (width, height) = frame.size();
    let rgb = frame.rgb8();
    let image = Image {
        width,
        height,
        pixels: rgb.as_chunks().0,
    };
    let Some((left, base, span)) = ribbon(&image) else {
        return Ok(None);
    };
    let panel = Panel {
        rgb: image.pixels,
        stride: width,
        width: span,
    };
    let scale = |n| panel.scale(n);
    if span < 220 || base < scale(620) || base + scale(980) > height {
        return Ok(None);
    }
    let above = |x, y, w, h| Rect {
        left: left + scale(x),
        right: left + scale(x + w),
        top: base - scale(y),
        bottom: base - scale(y - h),
    };
    let name = above(28, 615, 1060, 104);
    let level = above(26, 382, 380, 74);
    let rank = Rect {
        left: left + scale(30),
        right: left + scale(230),
        top: base + scale(297),
        bottom: base + scale(368),
    };
    let strip = Rect {
        left,
        right: left + span,
        top: base + scale(880),
        bottom: base + scale(972),
    };
    if [
        name,
        level,
        rank,
        strip,
        above(25, 300, 450, 90),
        above(490, 596, 605, 572),
    ]
    .into_iter()
    .any(|r| has_cursor(&image, r))
    {
        return Ok(None);
    }
    let pixels = image::ImageBuffer::from_raw(width as u32, height as u32, rgb.as_ref())
        .ok_or("invalid RGB frame")?;
    let rank_text = &ocr.read(&pixels, rank)?.text;
    let Some(rank) = rank_text
        .strip_prefix("Rank ")
        .and_then(|s| s.parse::<u8>().ok())
        .filter(|r| (1..=5).contains(r))
    else {
        return Ok(None);
    };
    let Some((rarity, name)) = title(ocr, &pixels, above(0, 35, 1095, 35), name)? else {
        return Ok(None);
    };
    let Some(weapon) = unique(
        patch
            .entities
            .weapons
            .iter()
            .filter(|w| w.entity.names.get("en") == Some(&name)),
    ) else {
        return Ok(None);
    };
    if rarity != weapon.rarity_stars
        || !matches_icon(&image, above(0, 596, 1095, 586), manifest, weapon.id)
    {
        return Ok(None);
    }
    let line = &ocr.read(&pixels, level)?.text;
    let Some((level, cap)) = line
        .strip_prefix("Level ")
        .and_then(|s| s.split_once('/'))
        .and_then(|(l, c)| Some((l.parse::<u8>().ok()?, c.parse::<u8>().ok()?)))
    else {
        return Ok(None);
    };
    let mut ascension = 0;
    for i in 0..6 {
        let [r, g, b] = image.row(base - scale(254))[left + scale(73 + 72 * i)];
        if r > 210 && g > 210 && b > 150 && i == ascension {
            ascension += 1
        } else if !(80..165).contains(&r) || r.abs_diff(g) > 20 || g.abs_diff(b) > 20 {
            return Ok(None);
        }
    }
    let ascension = ascension as u8;
    if weapon
        .levels
        .iter()
        .filter(|row| row.ascension == ascension)
        .map(|row| row.level)
        .max()
        != Some(cap)
    {
        return Ok(None);
    }
    let equipped_by = match manifest.owner(&panel, left, base, || None) {
        None if manifest.is_rover_owner(&panel, left, base) => None,
        reading => {
            let Some(owner) = owner(reading, &pixels, strip) else {
                return Ok(None);
            };
            Some(owner)
        }
    };
    let reading = WeaponObservation {
        weapon_id: Some(weapon.id),
        level: Some(level),
        ascension: Some(ascension),
        rank: Some(rank),
        equipped_by,
    };
    Ok(reading
        .clone()
        .merge(Default::default(), &[], patch)
        .ok()
        .map(|_| reading))
}

fn matches_icon(image: &Image, art: Rect, manifest: &Manifest, id: u32) -> bool {
    // Restore IconBig's transparent margins over black. Sample the gradient
    // between the stars and the art on each row, excluding the moving ribbon.
    let width = art.right - art.left;
    let height = art.bottom - art.top;
    let start = width * 490 / 1095;
    let mut icon = RgbaImage::new(width as u32, height as u32);
    for y in 0..height * 562 / 586 {
        let row = &image.row(art.top + y)[art.left..art.right];
        let [r, g, b] = row[start];
        let bg = ((299 * r as u32 + 587 * g as u32 + 114 * b as u32) / 1000) as u8;
        for (x, p) in row.iter().enumerate().skip(start) {
            let [r, g, b] = p.map(|v| v.saturating_sub(bg));
            icon.put_pixel(x as u32, y as u32, Rgba([r, g, b, 255]));
        }
    }
    let hash = icon_hash(&icon);
    let mut distance = 65;
    let mut rival = 65;
    for row in manifest
        .data()
        .icon_hashes
        .iter()
        .filter(|i| i.kind == EntityKind::Weapon)
    {
        let Ok(bits) = u64::from_str_radix(&row.hash, 16) else {
            return false;
        };
        let d = (bits ^ hash).count_ones();
        if row.base_id == id {
            distance = distance.min(d)
        } else {
            rival = rival.min(d)
        }
    }
    // The 4.0.8-4 stills differ by 2–6 bits. Some exact names share art.
    distance <= 6 && distance <= rival
}
