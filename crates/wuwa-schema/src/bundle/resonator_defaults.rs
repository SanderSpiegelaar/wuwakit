use crate::StatKey;
use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct ResonatorDefault {
    pub resonator_id: u32,
    pub scenario_id: String,
    pub energy_regen_floor_pct: f64,
    pub crit_rate_floor_pct: f64,
    pub score: DefaultScore,
    /// Requires the highest piece threshold of this Sonata.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub required_sonata_id: Option<u16>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum DefaultScore {
    // Braces make Serde reject extra fields in tagged variants.
    OwnDps {},
    StatWeights {
        /// Points per final displayed stat unit. Use hp_flat, atk_flat and def_flat for totals.
        weights: HashMap<StatKey, f64>,
    },
}
