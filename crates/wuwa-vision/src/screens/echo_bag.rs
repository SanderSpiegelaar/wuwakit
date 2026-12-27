//! English Echo Bag. A retry never supplies a partial list of rolls.
use crate::{
    anchors::Rect,
    frame::Frame,
    manifest::Manifest,
    ocr::Ocr,
    screen::classify,
    screens::panel::{owner, title, unique},
};
use image::{ImageBuffer, Rgb};
use std::error::Error;
use wuwakit_schema::{EchoObservation, GameDataBundle, StatKey, StatRoll, ValidationError};

pub(super) type Result<T> = std::result::Result<T, Box<dyn Error>>;
pub(super) type Pixels<'a> = ImageBuffer<Rgb<u8>, &'a [u8]>;

/// Returns None for an obstructed, unrecognized or inconsistent panel.
/// Instance matching belongs to the capture session, after stable reads.
pub fn read(
    frame: &Frame,
    ocr: &mut Ocr,
    manifest: &Manifest,
    patch: &GameDataBundle,
) -> Result<Option<EchoObservation>> {
    Ok(read_with_reason(frame, ocr, manifest, patch)?.ok())
}

#[derive(Debug, PartialEq, Eq)]
pub enum Deferred {
    NoPanel,
    Obstructed,
    PatchMismatch,
    Icons,
    Title,
    Identity,
    Level,
    Cost,
    Stat { row: usize },
    IncompleteStats,
    Invalid(Vec<ValidationError>),
}

/// A deferred frame can be retried. The outer error is a reader failure.
pub fn read_with_reason(
    frame: &Frame,
    ocr: &mut Ocr,
    manifest: &Manifest,
    patch: &GameDataBundle,
) -> Result<std::result::Result<EchoObservation, Deferred>> {
    let screen = classify(frame);
    let Some(bag) = screen.bag else {
        return Ok(Err(Deferred::NoPanel));
    };
    if screen.obstructed {
        return Ok(Err(Deferred::Obstructed));
    }
    if manifest.data().game_version != patch.patch {
        return Ok(Err(Deferred::PatchMismatch));
    }
    let icons = manifest.identify(frame, &bag);
    let (Some(art), Some(emblem)) = (icons.echo, icons.sonata) else {
        return Ok(Err(Deferred::Icons));
    };
    let (w, h) = frame.size();
    let rgb = frame.rgb8();
    let image = Pixels::from_raw(w as u32, h as u32, &rgb).ok_or("invalid RGB frame")?;
    let Some((rarity, name)) = title(ocr, &image, bag.rarity, bag.name)? else {
        return Ok(Err(Deferred::Title));
    };
    let Some(echo) = unique(
        patch
            .entities
            .echoes
            .iter()
            .filter(|e| e.entity.names.get("en") == Some(&name)),
    ) else {
        return Ok(Err(Deferred::Identity));
    };
    let Ok(sonata) = u16::try_from(emblem.id) else {
        return Ok(Err(Deferred::Identity));
    };
    if echo.id != art.id || !echo.sonata_ids.contains(&sonata) {
        return Ok(Err(Deferred::Identity));
    }

    let level = ocr
        .read(&image, bag.level)?
        .text
        .strip_prefix('+')
        .and_then(|n| n.parse::<u8>().ok());
    let cost = ocr
        .read(&image, bag.cost)?
        .text
        .strip_prefix("COST ")
        .and_then(|n| n.parse::<u8>().ok());
    let Some(level) = level else {
        return Ok(Err(Deferred::Level));
    };
    if cost != Some(echo.cost) {
        return Ok(Err(Deferred::Cost));
    }
    if (level >= 10)
        != ((bag.level.right - bag.level.left) * 10 > bag.rarity.right - bag.rarity.left)
    {
        return Ok(Err(Deferred::Level));
    }

    let scale = |n: usize| (n * (bag.rarity.right - bag.rarity.left) + 547) / 1095;
    let mut stats = Vec::new();
    for (i, &row) in bag.stats.iter().enumerate() {
        if i == 1 {
            continue;
        }
        let line = |offset| Rect {
            left: row.left + scale(111),
            right: row.left + scale(818),
            top: row.top + scale(offset),
            bottom: row.top + scale(offset + 66),
        };
        let mut label = text(ocr, &image, line(4), scale(16))?;
        if row.bottom - row.top > scale(100) {
            label.push(' ');
            label.push_str(&text(ocr, &image, line(73), scale(16))?);
        }
        let value = text(
            ocr,
            &image,
            Rect {
                left: row.left + scale(820),
                right: row.left + scale(1090),
                top: row.top + scale(2),
                bottom: row.top + scale(72),
            },
            scale(16),
        )?;
        let Some(roll) = stat(&label, &value) else {
            return Ok(Err(Deferred::Stat { row: i }));
        };
        stats.push(roll);
    }
    // A covered final value can leave its label where the heading should be.
    if stats.len() < 6 {
        let end = bag.stats.last().unwrap().bottom;
        let heading = Rect {
            left: bag.rarity.left + scale(24),
            right: bag.rarity.left + scale(310),
            top: end + scale(52),
            bottom: end + scale(130),
        };
        if heading.bottom > bag.owner.top || ocr.read(&image, heading)?.text != "Echo Skill" {
            return Ok(Err(Deferred::IncompleteStats));
        }
    }
    let equipped_by = owner(icons.owner, &image, bag.owner);
    let observation = EchoObservation {
        echo_id: Some(echo.id),
        sonata_id: Some(sonata),
        cost,
        rarity: Some(rarity),
        level: Some(level),
        main_stat: Some(stats.remove(0)),
        substats: Some(stats),
        equipped_by,
        equipped_slot: None,
        locked: icons.locked,
        discarded: icons.discarded,
    };
    Ok(crate::validate::echo(observation, patch).map_err(Deferred::Invalid))
}

fn text(ocr: &mut Ocr, image: &Pixels<'_>, r: Rect, pad: usize) -> Result<String> {
    trimmed_text(ocr, image, r, pad, 220)
}

pub(super) fn trimmed_text(
    ocr: &mut Ocr,
    image: &Pixels<'_>,
    mut r: Rect,
    pad: usize,
    threshold: u8,
) -> Result<String> {
    let ink =
        |x: &usize| (r.top..r.bottom).any(|y| image.get_pixel(*x as u32, y as u32)[0] > threshold);
    let mut cols = r.left..r.right;
    let Some(first) = cols.find(ink) else {
        return Ok(String::new());
    };
    let Some(last) = cols.rfind(ink) else {
        return Ok(String::new());
    };
    r.left = first.saturating_sub(pad);
    r.right = (last + pad).min(image.width() as usize);
    Ok(ocr.read(image, r)?.text.clone())
}

pub(super) fn stat(label: &str, raw: &str) -> Option<StatRoll> {
    use StatKey::*;
    let (key, number) = if let Some(n) = raw.strip_suffix('%') {
        let (whole, tenth) = n.split_once('.')?;
        if whole.is_empty()
            || tenth.len() != 1
            || !whole
                .bytes()
                .chain(tenth.bytes())
                .all(|b| b.is_ascii_digit())
        {
            return None;
        }
        let key = match label {
            "ATK" => AtkPct,
            "HP" => HpPct,
            "DEF" => DefPct,
            "Crit. Rate" => CritRate,
            "Crit. DMG" => CritDmg,
            "Energy Regen" => EnergyRegen,
            "Basic Attack DMG Bonus" => BasicDmg,
            "Heavy Attack DMG Bonus" => HeavyDmg,
            "Resonance Skill DMG Bonus" => SkillDmg,
            "Resonance Liberation DMG Bonus" => LiberationDmg,
            "Healing Bonus" => HealingBonus,
            "Glacio DMG Bonus" => GlacioDmg,
            "Fusion DMG Bonus" => FusionDmg,
            "Electro DMG Bonus" => ElectroDmg,
            "Aero DMG Bonus" => AeroDmg,
            "Spectro DMG Bonus" => SpectroDmg,
            "Havoc DMG Bonus" => HavocDmg,
            _ => return None,
        };
        (key, n)
    } else {
        if !raw.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        (
            match label {
                "ATK" => AtkFlat,
                "HP" => HpFlat,
                "DEF" => DefFlat,
                _ => return None,
            },
            raw,
        )
    };
    Some(StatRoll {
        key,
        value: number.parse().ok()?,
    })
}

#[test]
fn missing_percent_is_not_a_flat_roll() {
    for label in ["ATK", "HP", "DEF"] {
        assert_eq!(stat(label, "8.6"), None);
        assert_eq!(stat(label, "86%"), None);
    }
}
