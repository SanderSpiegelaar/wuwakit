use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::{
    Loadout, MaterialBalance,
    bundle::combat_constants::Enemy,
    import::{ImportAnswer, ImportPlan},
};

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum SolverRequest {
    Evaluate {
        loadout: Loadout,
        // Teammates without a loadout are reported as missing builds.
        teammates: Vec<Loadout>,
        scenario: String,
        stage: Option<Enemy>,
    },
    Search {
        resonator_id: u32,
        scenario: Option<String>,
        stage: Option<Enemy>,
        cost_limit: u8,
        energy_regen_floor_pct: Option<f64>,
        crit_rate_floor_pct: Option<f64>,
        include: Vec<Uuid>,
        exclude: Vec<Uuid>,
        shortlist: Option<u32>,
    },
    Tune {
        instance_id: Uuid,
        cost_limit: u8,
        shortlist: Option<u32>,
    },
    TeamSearch {
        squads: Vec<SquadRequest>,
    },
    Bottlenecks {
        squad: SquadRequest,
    },
    Ranking {
        squads: Vec<WeightedSquad>,
        balances: Vec<MaterialBalance>,
    },
    Schedule {
        squads: Vec<WeightedSquad>,
        balances: Vec<MaterialBalance>,
        waveplates_per_day: u32,
        days: u32,
    },
    Import {
        format: ImportFormat,
        json: String,
    },
    ReviewImport {
        plan: Box<ImportPlan>,
        answers: Vec<ImportAnswer>,
    },
    ApplyImport {
        plan: Box<ImportPlan>,
        answers: Vec<ImportAnswer>,
    },
    Export {
        format: ExportFormat,
    },
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct WeightedSquad {
    pub scenario: String,
    pub stage: Option<Enemy>,
    pub weight: f64,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct SquadRequest {
    pub scenario: String,
    pub stage: Option<Enemy>,
    pub weight: f64,
    pub overrides: Vec<MemberOverride>,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct MemberOverride {
    pub resonator_id: u32,
    pub cost_limit: u8,
    pub energy_regen_floor_pct: Option<f64>,
    pub crit_rate_floor_pct: Option<f64>,
    pub include: Vec<Uuid>,
    pub exclude: Vec<Uuid>,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum ImportFormat {
    Wos,
    WutheringTools,
    TacetLab,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum ExportFormat {
    Wos {},
    WutheringTools {},
    TacetLab {
        exported_at: String,
        #[ts(type = "number")]
        timestamp_ms: u64,
    },
}

/// Five-star Echo. Each entry names a substat, regardless of its rolled value.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct TuningOddsRequest {
    pub level: u8,
    pub current: Vec<crate::StatKey>,
    pub wanted: Vec<crate::StatKey>,
}
