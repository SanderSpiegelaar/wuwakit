use serde::{Deserialize, Deserializer, Serialize, de::Error};
use ts_rs::TS;
use uuid::Uuid;

use crate::StatRoll;

// Serde supplies None for absent fields. Present null is valid only when T itself accepts it.
pub(crate) fn observed<'de, T: Deserialize<'de>, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

fn instance_id<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Uuid, D::Error> {
    let raw = String::deserialize(deserializer)?;
    let id = Uuid::parse_str(&raw).map_err(D::Error::custom)?;
    if raw != id.to_string() {
        return Err(D::Error::custom("expected a lowercase hyphenated UUID"));
    }
    Ok(id)
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct EchoItem {
    #[serde(deserialize_with = "instance_id")]
    pub instance_id: Uuid,
    pub echo_id: u32,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub sonata_id: Option<u16>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub cost: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub rarity: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub level: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub main_stat: Option<StatRoll>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub substats: Option<Vec<StatRoll>>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub fingerprint: Option<String>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub equipped_by: Option<Option<u32>>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub equipped_slot: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub locked: Option<bool>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub discarded: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct WeaponItem {
    #[serde(deserialize_with = "instance_id")]
    pub instance_id: Uuid,
    pub weapon_id: u32,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub level: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub ascension: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub rank: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub equipped_by: Option<Option<u32>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct ResonatorState {
    pub resonator_id: u32,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub level: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub ascension: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub resonance_chain: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub forte: Option<ForteLevels>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub inherent_skills: Option<[bool; 2]>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub minor_nodes: Option<[bool; 8]>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct ForteLevels {
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub normal: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub skill: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub circuit: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub liberation: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub intro: Option<u8>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct MaterialBalance {
    pub item_id: u32,
    #[ts(type = "number")]
    pub quantity: u64,
}
