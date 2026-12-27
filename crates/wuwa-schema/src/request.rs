use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::{Loadout, bundle::combat_constants::Enemy};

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
}
