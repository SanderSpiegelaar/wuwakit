use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{collections::HashMap, error::Error, fs, io, path::Path};
use wuwakit_schema::{
    ScannerManifest,
    manifest::{EntityKind, HashAlgorithm, IconHash, LegalRolls, ScannerModel, TemplateBundle},
    parse_bundle,
};
use wuwakit_vision::{
    hash::{HASH_ALGORITHM, HASH_VERSION, icon_hash},
    manifest::{Manifest, Template},
};

const MODEL_HASH: &str = "b5f833dfc5d0eb71da397b4efa06ebeee9b431b690a47d6af40d77d8eabc557f";

#[derive(Deserialize)]
struct Report {
    icons: Vec<Owner>,
}

#[derive(Deserialize)]
struct Owner {
    id: String,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    field: String,
    key: String,
}

fn sha(bytes: &[u8]) -> String {
    use std::fmt::Write;
    let mut result = String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        write!(result, "{byte:02x}").unwrap();
    }
    result
}

pub(super) fn build(dir: &Path, prefix: &str) -> Result<(), Box<dyn Error>> {
    use EntityKind::*;
    use io::Read;
    let mut model = Vec::new();
    io::stdin().read_to_end(&mut model)?;
    if sha(&model) != MODEL_HASH {
        return Err("OCR model SHA-256 mismatch".into());
    }
    let bundle = parse_bundle(&fs::read_to_string(dir.join("game-data.json"))?)
        .map_err(|e| format!("invalid bundle: {e:?}"))?;
    let report: Report = serde_json::from_slice(&fs::read(dir.join("report.json"))?)?;
    let e = &bundle.entities;
    let mut owners = HashMap::new();
    for r in &e.resonators {
        owners.insert(r.entity.slug.clone(), (Resonator, r.id));
    }
    for w in &e.weapons {
        owners.insert(w.entity.slug.clone(), (Weapon, w.id));
    }
    for i in &e.items {
        owners.insert(i.entity.slug.clone(), (Item, i.id));
    }
    for s in &e.sonatas {
        owners.insert(s.entity.slug.clone(), (Sonata, u32::from(s.id)));
    }
    for echo in &e.echoes {
        let slug = &echo.entity.slug;
        owners.insert(slug.clone(), (Echo, echo.id));
        for index in 0..echo.phantoms.len() {
            owners.insert(format!("{slug}/phantom-{index}"), (Echo, echo.id));
        }
    }

    let mut icon_hashes = Vec::new();
    let mut templates = Vec::new();
    for owner in report.icons {
        let (kind, base_id) = owners.remove(&owner.id).ok_or("unknown icon owner")?;
        for asset in owner.assets {
            let key = asset.key.strip_prefix("icons/").ok_or("invalid icon key")?;
            if key.contains(['/', '\\']) {
                return Err("invalid icon path".into());
            }
            let bytes = fs::read(dir.join(&asset.key))?;
            if key.split('.').next() != Some(&sha(&bytes)) {
                return Err("icon digest mismatch".into());
            }
            let image = image::load_from_memory(&bytes)?.into_rgba8();
            let hash = match (kind, asset.field.as_str()) {
                (Echo, "IconBig") | (Sonata, "FetterElementPath") | (Resonator, "RoleHeadIcon") => {
                    let template = Template::new(kind, base_id, &image)?;
                    let hash = template.hash.clone();
                    templates.push(template);
                    hash
                }
                _ => format!("{:016x}", icon_hash(&image)),
            };
            icon_hashes.push(IconHash {
                kind,
                base_id,
                hash,
            });
        }
    }
    if !owners.is_empty() {
        return Err("missing icon owner".into());
    }
    let templates = serde_json::to_string(&templates)? + "\n";
    let template_hash = sha(templates.as_bytes());
    let manifest = ScannerManifest {
        game_version: bundle.patch.clone(),
        hash_algorithm: HashAlgorithm {
            name: HASH_ALGORITHM.into(),
            version: HASH_VERSION,
        },
        icon_hashes,
        legal_rolls: LegalRolls {
            main_stats: bundle.echo_tables.main_stats.clone(),
            substats: bundle.echo_tables.substats.clone(),
        },
        template_bundle: Some(TemplateBundle {
            url: format!("{prefix}{template_hash}/panel-hashes.json"),
            sha256: template_hash,
        }),
        models: vec![ScannerModel {
            name: wuwakit_vision::ocr::OCR_NAME.into(),
            version: "3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b".into(),
            url: format!("{prefix}{MODEL_HASH}/inference.onnx"),
            sha256: MODEL_HASH.into(),
        }],
    };
    let manifest = serde_json::to_string(&manifest)?;
    let hash = sha(manifest.as_bytes());
    Manifest::install(
        &mut None,
        &manifest,
        &hash,
        &bundle,
        Some(templates.as_bytes()),
    )?;
    println!(
        "{}",
        json!({"manifest":manifest,"templates":templates,"hash":hash})
    );
    Ok(())
}
