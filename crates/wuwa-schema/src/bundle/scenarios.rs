use super::effects::ActiveBuff;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Scenario {
    pub id: String,
    /// A solo Resonator is a team of one.
    pub resonator_ids: Vec<u32>,
    /// Resolves level, resistances and optional base DEF in combat constants.
    pub enemy_id: String,
    pub hits: Vec<ScenarioHit>,
    pub duration_seconds: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ScenarioHit {
    pub resonator_id: u32,
    pub hit: HitReference,
    pub count: u32,
    pub active_buffs: Vec<ActiveBuff>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum HitReference {
    Resonator {
        #[ts(type = "number")]
        hit_id: u64,
    },
    /// Zero-based index in this Echo's hits at the equipped rarity. The count belongs to this
    /// Echo, so another main-slot Echo gets no damage from the entry.
    MainEcho { echo_id: u32, index: u32 },
}
