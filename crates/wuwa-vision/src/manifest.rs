//! Verified scanner patch and the optional DATA-16 panel templates.
use crate::hash::icon_hash;
use image::{
    Rgba, RgbaImage,
    imageops::{self, FilterType},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use wuwakit_schema::bundle::entities::Element;
use wuwakit_schema::{GameDataBundle, ScannerManifest, manifest::EntityKind, parse_manifest};

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Template {
    pub kind: EntityKind,
    pub base_id: u32,
    pub hash: String,
    pub bits: [u64; 11],
}

impl Template {
    /// DATA-16 inputs: IconBig, FetterElementPath, RoleHeadIcon respectively.
    pub fn new(kind: EntityKind, base_id: u32, icon: &RgbaImage) -> Result<Self, &'static str> {
        let (size, background, x, y, w, h) = match kind {
            EntityKind::Echo => ((732, 392), [38, 52, 64, 255], 330, 52, 402, 298),
            EntityKind::Sonata => ((76, 76), [16, 32, 48, 255], 10, 10, 56, 56),
            EntityKind::Resonator => ((80, 80), [136, 153, 170, 255], 7, 7, 66, 66),
            _ => return Err("unsupported panel template"),
        };
        if icon.dimensions() != size {
            return Err("unexpected icon dimensions");
        }
        let mut crop = RgbaImage::from_pixel(w, h, Rgba(background));
        imageops::overlay(&mut crop, icon, -x, -y);
        Ok(Self {
            kind,
            base_id,
            hash: format!("{:016x}", icon_hash(icon)),
            bits: fingerprint(&crop),
        })
    }
}

// Overlapping strips preserve local detail. Luminance alone loses recolors
// (e.g. the Kernel Puppets), so also hash luminance and chroma in 8×8 cells.
pub(crate) fn fingerprint(crop: &RgbaImage) -> [u64; 11] {
    let small = imageops::resize(crop, 64, 64, FilterType::Triangle);
    let mut bits = [0; 11];
    for (x, b) in bits[..3].iter_mut().enumerate() {
        *b = icon_hash(&imageops::crop_imm(&small, x as u32 * 16, 0, 32, 64).to_image());
    }
    for pixel in imageops::resize(&small, 8, 8, FilterType::Triangle).pixels() {
        let [r, g, b, _] = pixel.0.map(i32::from);
        let l = (299 * r + 587 * g + 114 * b) / 1000;
        for (word, bit) in bits[3..].iter_mut().zip([
            l > 95,
            l > 165,
            r - g > 30,
            r - b > 30,
            g - r > 30,
            g - b > 30,
            b - r > 30,
            b - g > 30,
        ]) {
            *word = (*word << 1) | u64::from(bit);
        }
    }
    bits
}

pub struct Manifest {
    data: ScannerManifest,
    pub(crate) templates: Vec<Template>,
    pub(crate) rover: HashMap<u32, u32>,
}

pub(crate) fn check(bytes: &[u8], expected: &str) -> Result<(), String> {
    if expected.len() != 64
        || !expected.bytes().all(|b| b.is_ascii_hexdigit())
        || Sha256::digest(bytes)
            .iter()
            .enumerate()
            .any(|(i, &b)| u8::from_str_radix(&expected[2 * i..2 * i + 2], 16) != Ok(b))
    {
        return Err("SHA-256 mismatch".into());
    }
    Ok(())
}

impl Manifest {
    pub fn data(&self) -> &ScannerManifest {
        &self.data
    }
    /// Assign only after both artifacts and the patch references have passed.
    pub fn install(
        active: &mut Option<Self>,
        json: &str,
        sha256: &str,
        bundle: &GameDataBundle,
        templates: Option<&[u8]>,
    ) -> Result<(), String> {
        check(json.as_bytes(), sha256)?;
        let data =
            parse_manifest(json, bundle).map_err(|e| format!("{}: {}", e.path, e.message))?;
        for icon in &data.icon_hashes {
            if icon.hash.len() != 16 || !icon.hash.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("invalid DCT hash".into());
            }
        }
        let templates = match (&data.template_bundle, templates) {
            (None, None) => vec![],
            (Some(reference), Some(bytes)) => {
                check(bytes, &reference.sha256)?;
                let rows: Vec<Template> =
                    serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
                if rows.is_empty()
                    || rows.iter().any(|t| {
                        !data
                            .icon_hashes
                            .iter()
                            .any(|i| i.kind == t.kind && i.base_id == t.base_id && i.hash == t.hash)
                    })
                {
                    return Err("incompatible panel templates".into());
                }
                // An absent template lets a similar icon pass as certain.
                if data.icon_hashes.iter().any(|i| {
                    use EntityKind::{Echo, Resonator, Sonata};
                    matches!(i.kind, Echo | Sonata | Resonator)
                        && !rows
                            .iter()
                            .any(|t| t.kind == i.kind && t.base_id == i.base_id)
                }) {
                    return Err("incomplete panel templates".into());
                }
                // Each Phantom has its own art under the base ID.
                for echo in &bundle.entities.echoes {
                    let art: HashSet<_> = rows
                        .iter()
                        .filter(|t| t.kind == EntityKind::Echo && t.base_id == echo.id)
                        .map(|t| &t.hash)
                        .collect();
                    if !art.is_empty() && art.len() <= echo.phantoms.len() {
                        return Err(format!("incomplete Phantom templates for Echo {}", echo.id));
                    }
                }
                rows
            }
            _ => return Err("missing or unexpected template bundle".into()),
        };
        // The six original Sonata emblems also serve as attribute badges.
        let rover = bundle
            .entities
            .resonators
            .iter()
            .filter(|r| r.entity.slug.starts_with("rover-"))
            .map(|r| {
                (
                    r.id,
                    match r.element {
                        Element::Glacio => 1,
                        Element::Fusion => 2,
                        Element::Electro => 3,
                        Element::Aero => 4,
                        Element::Spectro => 5,
                        Element::Havoc => 6,
                    },
                )
            })
            .collect();
        *active = Some(Self {
            data,
            templates,
            rover,
        });
        Ok(())
    }
}
