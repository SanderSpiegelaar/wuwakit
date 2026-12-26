use crate::{StatKey, StatRoll};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct EchoTables {
    pub main_stats: Vec<MainStats>,
    pub substats: Vec<SubstatTiers>,
    pub costs: Vec<EchoCosts>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct MainStats {
    #[ts(type = "1 | 3 | 4")]
    pub cost: u8,
    pub rarity_stars: u8,
    pub level: u8,
    pub variable: Vec<StatRoll>,
    pub fixed: StatRoll,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct SubstatTiers {
    pub rarity_stars: u8,
    pub key: StatKey,
    /// Ascending displayed points or percentages, as in StatRoll.
    pub values: Vec<f64>,
    /// Absent when only legal values are known.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub odds: Option<TierOdds>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct TierOdds {
    /// Probability per tier in values order, summing to one.
    pub weights: Vec<f64>,
    /// Key in scripts/ingest/sources.json. DATA-12 checks membership, Rust checks nonempty.
    pub source: String,
    pub confirmed: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct EchoCosts {
    pub rarity_stars: u8,
    /// Index zero is EXP from +0 to +1.
    pub exp_per_level: Vec<u32>,
    pub slot_unlock_levels: Vec<u8>,
    pub tuners_per_tune: u16,
    pub shell_credits_per_tune: u32,
}
