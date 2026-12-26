//! Patch data shared by ingestion, desktop and browser.
pub mod combat_constants;
pub mod convene;
pub mod echo_tables;
pub mod effects;
pub mod entities;
pub mod resonator_defaults;
pub mod scenarios;
pub mod upgrade_costs;
mod validate;
pub mod yields;
pub use validate::{BundleError, parse_bundle, validate_bundle};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct GameDataBundle {
    pub patch: String,
    pub required_wos_schema_version: u32,
    pub entities: entities::Entities,
    pub echo_tables: echo_tables::EchoTables,
    pub upgrade_costs: upgrade_costs::UpgradeCosts,
    pub combat_constants: combat_constants::CombatConstants,
    pub yields: Vec<yields::ActivityYield>,
    pub convene: convene::Convene,
    pub scenarios: Vec<scenarios::Scenario>,
    pub resonator_defaults: Vec<resonator_defaults::ResonatorDefault>,
}
