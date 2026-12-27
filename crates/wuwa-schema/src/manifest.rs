//! Patch-specific recognition data shared by ingestion and the scanner.
use crate::{
    GameDataBundle, ValidationCode, ValidationError,
    account::observed,
    bundle::echo_tables::{MainStats, SubstatTiers},
};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct ScannerManifest {
    /// The bundle's `patch`, such as `4.0`.
    pub game_version: String,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub template_bundle: Option<TemplateBundle>,
    pub hash_algorithm: HashAlgorithm,
    pub icon_hashes: Vec<IconHash>,
    pub legal_rolls: LegalRolls,
    pub models: Vec<ScannerModel>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct TemplateBundle {
    pub url: String,
    pub sha256: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct ScannerModel {
    pub name: String,
    pub version: String,
    pub url: String,
    pub sha256: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct HashAlgorithm {
    pub name: String,
    pub version: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct LegalRolls {
    pub main_stats: Vec<MainStats>,
    pub substats: Vec<SubstatTiers>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum EntityKind {
    Resonator,
    Weapon,
    Echo,
    Sonata,
    Item,
}

/// Phantom art shares the original Echo's MonsterId.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct IconHash {
    pub kind: EntityKind,
    pub base_id: u32,
    pub hash: String,
}

fn invalid(path: impl Into<String>, message: &str) -> ValidationError {
    ValidationError {
        code: ValidationCode::InvalidField,
        path: path.into(),
        message: message.into(),
    }
}

fn check_sha256(value: &str, path: &str) -> Result<(), ValidationError> {
    if value.len() != 64 || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(invalid(path, "Expected 64 hexadecimal digits"));
    }
    Ok(())
}

fn check_filled(value: &str, path: &str) -> Result<(), ValidationError> {
    if value.trim().is_empty() {
        return Err(invalid(path, "Expected a nonempty value"));
    }
    Ok(())
}

pub fn parse_manifest(
    json: &str,
    bundle: &GameDataBundle,
) -> Result<ScannerManifest, ValidationError> {
    let manifest = serde_json::from_str(json).map_err(|error| ValidationError {
        code: ValidationCode::InvalidJson,
        path: "$".into(),
        message: error.to_string(),
    })?;
    validate_manifest(&manifest, bundle)?;
    Ok(manifest)
}

/// The caller supplies the validated bundle for the same patch.
pub fn validate_manifest(
    manifest: &ScannerManifest,
    bundle: &GameDataBundle,
) -> Result<(), ValidationError> {
    if manifest.game_version != bundle.patch {
        return Err(invalid("gameVersion", "Version differs from the bundle"));
    }
    let algorithm = &manifest.hash_algorithm;
    if algorithm.name != "dct" || algorithm.version != 1 {
        return Err(invalid(
            "hashAlgorithm",
            "Unsupported icon hash algorithm or version",
        ));
    }
    if manifest.legal_rolls.main_stats != bundle.echo_tables.main_stats
        || manifest.legal_rolls.substats != bundle.echo_tables.substats
    {
        return Err(invalid("legalRolls", "Rolls differ from the bundle"));
    }
    if let Some(template) = &manifest.template_bundle {
        check_filled(&template.url, "templateBundle.url")?;
        check_sha256(&template.sha256, "templateBundle.sha256")?;
    }
    let mut names = HashSet::new();
    for (i, model) in manifest.models.iter().enumerate() {
        if model.name.trim().is_empty() || !names.insert(&model.name) {
            return Err(invalid(
                format!("models[{i}].name"),
                "Expected a unique, nonempty model name",
            ));
        }
        check_filled(&model.version, &format!("models[{i}].version"))?;
        check_filled(&model.url, &format!("models[{i}].url"))?;
        check_sha256(&model.sha256, &format!("models[{i}].sha256"))?;
    }
    let entities = &bundle.entities;
    for (i, icon) in manifest.icon_hashes.iter().enumerate() {
        let id = icon.base_id;
        let known = match icon.kind {
            EntityKind::Resonator => entities.resonators.iter().any(|e| e.id == id),
            EntityKind::Weapon => entities.weapons.iter().any(|e| e.id == id),
            EntityKind::Echo => entities.echoes.iter().any(|e| e.id == id),
            EntityKind::Sonata => entities.sonatas.iter().any(|e| u32::from(e.id) == id),
            EntityKind::Item => entities.items.iter().any(|e| e.id == id),
        };
        if !known {
            return Err(ValidationError {
                code: ValidationCode::UnknownPatchId,
                path: format!("iconHashes[{i}].baseId"),
                message: "ID absent from this entity kind in the bundle".into(),
            });
        }
        if icon.hash.len() != 16 || !icon.hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(invalid(
                format!("iconHashes[{i}].hash"),
                "Expected 16 hexadecimal digits",
            ));
        }
    }
    Ok(())
}
