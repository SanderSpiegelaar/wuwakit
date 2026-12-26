use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ActivityYield {
    pub activity_id: u32,
    pub waveplates_per_run: u16,
    /// Highest sourced SOL3 Phase.
    pub sol3_phase: u8,
    pub drops: Vec<MaterialYield>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct MaterialYield {
    pub item_id: u32,
    pub expected_quantity_per_run: f64,
    /// Key in scripts/ingest/sources.json. DATA-12 checks membership, Rust checks nonempty.
    pub source: String,
}
