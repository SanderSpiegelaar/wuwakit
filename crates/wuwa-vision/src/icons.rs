//! Echo Bag recognition. Distances count differing bits, lower is better.
use crate::{
    anchors::EchoBag,
    frame::Frame,
    manifest::{Manifest, Template, fingerprint},
};
use image::{Rgba, RgbaImage};
use wuwakit_schema::manifest::EntityKind::{self, Echo, Resonator, Sonata};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Match {
    pub id: u32,
    pub distance: u32,
    pub runner_up: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Owner {
    Unequipped,
    Equipped(Match),
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Reading {
    pub echo: Option<Match>,
    pub sonata: Option<Match>,
    pub owner: Option<Owner>,
    pub locked: Option<bool>,
    pub discarded: Option<bool>,
}

const PORTRAIT_LIMIT: u32 = 85;
const PORTRAIT_GAP: u32 = 18;

fn nearest<'a>(
    bits: [u64; 11],
    rows: impl Iterator<Item = &'a Template>,
    limit: u32,
    gap: u32,
) -> Option<Match> {
    let mut best: Option<Match> = None;
    let mut second = None;
    // Count each base ID once. Shape carries more weight than color for
    // Echoes so Fractured variants separate despite the panel lighting.
    for row in rows {
        let distance = bits
            .iter()
            .zip(row.bits)
            .enumerate()
            .map(|(i, (a, b))| (a ^ b).count_ones() * if row.kind == Echo && i < 3 { 3 } else { 1 })
            .sum();
        let id = row.base_id;
        if let Some(old) = best {
            if old.id == id && old.distance <= distance {
                continue;
            }
            if old.distance <= distance {
                second = Some(second.unwrap_or(u32::MAX).min(distance));
                continue;
            }
            if old.id != id {
                second = Some(old.distance);
            }
        }
        best = Some(Match {
            id,
            distance,
            runner_up: None,
        });
    }
    best.filter(|m| m.distance <= limit && second.is_none_or(|d| d >= m.distance + gap))
        .map(|m| Match {
            runner_up: second,
            ..m
        })
}

pub(crate) struct Panel<'a> {
    pub(crate) rgb: &'a [[u8; 3]],
    pub(crate) stride: usize,
    pub(crate) width: usize,
}
impl Panel<'_> {
    pub(crate) fn scale(&self, n: usize) -> usize {
        (n * self.width + 547) / 1095
    }
    fn owner_portrait(&self, left: usize, base: usize) -> RgbaImage {
        self.crop(left + self.scale(30), base + self.scale(894), 60, 60)
    }

    fn crop(&self, x: usize, y: usize, w: usize, h: usize) -> RgbaImage {
        RgbaImage::from_fn(self.scale(w) as u32, self.scale(h) as u32, |i, j| {
            let [r, g, b] = self.rgb[(y + j as usize) * self.stride + x + i as usize];
            Rgba([r, g, b, 255])
        })
    }
}

impl Manifest {
    pub(crate) fn owner(
        &self,
        p: &Panel,
        l: usize,
        b: usize,
        badge: impl FnOnce() -> Option<Match>,
    ) -> Option<Owner> {
        // Only sample the portrait square. A flat blue-grey empty slot is positive
        // evidence of no owner. No pixels from the adjacent text enter a hash.
        let portrait = p.owner_portrait(l, b);
        if portrait
            .pixels()
            .all(|v| (110..155).contains(&v[0]) && (140..180).contains(&v[1]) && v[2] > v[1])
        {
            Some(Owner::Unequipped)
        } else {
            self.portrait(&portrait, badge()).map(Owner::Equipped)
        }
    }

    pub(crate) fn is_rover_owner(&self, panel: &Panel, left: usize, base: usize) -> bool {
        // Weapon panels lack a badge. Let Rover variants tie with each other,
        // but require the usual margin over every other Resonator.
        let bits = fingerprint(&panel.owner_portrait(left, base));
        let portraits = self.templates.iter().filter(|t| t.kind == Resonator);
        let rovers = portraits
            .clone()
            .filter(|t| self.rover.contains_key(&t.base_id));
        let Some(best) = nearest(bits, rovers, PORTRAIT_LIMIT, 0) else {
            return false;
        };
        let others = portraits.filter(|t| !self.rover.contains_key(&t.base_id));
        nearest(bits, others, best.distance + PORTRAIT_GAP - 1, 0).is_none()
    }

    pub(crate) fn portrait(&self, portrait: &RgbaImage, badge: Option<Match>) -> Option<Match> {
        // A missing badge must leave the tied Rover portraits in contention.
        // Removing them would promote a weaker, unrelated portrait.
        let candidates = self
            .templates
            .iter()
            .filter(|t| t.kind == Resonator)
            .filter(|t| {
                self.rover
                    .get(&t.base_id)
                    .is_none_or(|&id| badge.is_none_or(|m| m.id == id))
            });
        nearest(
            fingerprint(portrait),
            candidates,
            PORTRAIT_LIMIT,
            PORTRAIT_GAP,
        )
        .filter(|m| badge.is_some() || !self.rover.contains_key(&m.id))
    }

    pub fn identify(&self, frame: &Frame, bag: &EchoBag) -> Reading {
        let (stride, height) = frame.size();
        let l = bag.rarity.left;
        let b = bag.rarity.bottom;
        let width = bag.rarity.right.saturating_sub(l);
        if width < 220
            || bag.rarity.right > stride
            || b < width / 2
            || b > height.saturating_sub(width)
            || bag.selected_tile.left > stride - width / 4
            || bag.selected_tile.top > height.saturating_sub(width / 4)
        {
            return Reading::default();
        }
        let rgb = frame.rgb8();
        let p = Panel {
            rgb: rgb.as_chunks().0,
            stride,
            width,
        };
        let panel = |x, y, w, h| p.crop(l + p.scale(x), b - p.scale(y), w, h);
        // Layout coordinates are relative to the measured rarity ribbon. The
        // right portion of IconBig avoids labels, buttons and the rarity gradient.
        let rows = |kind: EntityKind| self.templates.iter().filter(move |t| t.kind == kind);
        let echo = nearest(fingerprint(&panel(494, 509, 601, 446)), rows(Echo), 113, 10);
        let single = bag.sonata.left < l + p.scale(143);
        let sonata = nearest(
            fingerprint(&panel(if single { 145 } else { 180 }, 446, 40, 40)),
            rows(Sonata),
            118,
            22,
        );

        let owner = self.owner(&p, l, b, || {
            let tile = bag.selected_tile;
            nearest(
                fingerprint(&p.crop(tile.left + p.scale(37), tile.top + p.scale(94), 40, 40)),
                rows(Sonata).filter(|t| t.base_id <= 6),
                120,
                35,
            )
        });

        // Require a visible white body before testing the gap in the shackle.
        let shackle = panel(341, 124, 5, 5);
        let locked = if !panel(334, 114, 10, 5).pixels().all(|v| v[1] > 180) {
            None
        } else if shackle.pixels().any(|v| v[1] > 180) {
            Some(true)
        } else if shackle.pixels().all(|v| v[1] < 80) {
            Some(false)
        } else {
            None
        };
        let heart = panel(80, 124, 8, 7);
        let discarded = if heart
            .pixels()
            .all(|v| v[0] > 200 && v[1] < 120 && v[2] < 120)
        {
            Some(true)
        } else if heart
            .pixels()
            .all(|v| v[0] > 220 && v[1] > 220 && v[2] > 220)
        {
            Some(false)
        } else {
            None
        };
        Reading {
            echo,
            sonata,
            owner,
            locked,
            discarded,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn phantom_and_base_share_one_candidate_and_sonata_is_independent() {
        let rows: Vec<Template> =
            serde_json::from_str(include_str!("../tests/golden/panel-hashes.json")).unwrap();
        let match_hash = |hash: &str, kind| {
            let bits = rows.iter().find(|t| t.hash == hash).unwrap().bits;
            nearest(bits, rows.iter().filter(|t| t.kind == kind), 0, 1)
                .unwrap()
                .id
        };
        // DATA-15 Gulpuff IconBig and its phantom-0, followed by two emblems.
        assert_eq!(match_hash("b54b48b48b496d6b", Echo), 390070076);
        assert_eq!(match_hash("b55a48b44b5da969", Echo), 390070076);
        for id in [3, 4] {
            let t = rows
                .iter()
                .find(|t| t.kind == Sonata && t.base_id == id)
                .unwrap();
            assert_eq!(match_hash(&t.hash, Sonata), id);
        }
    }
}
