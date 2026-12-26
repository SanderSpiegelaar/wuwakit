use super::entities::Element;
use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct CombatConstants {
    /// Holds only classes with a source. Tune Break against any other class is unsupported.
    pub tune_break_multipliers: HashMap<EnemyClass, f64>,
    pub tables: Vec<CombatTable>,
    pub enemies: Vec<Enemy>,
}

#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Mechanic {
    TuneBreak,
    TuneConcord,
    SpectroFrazzle,
    AeroErosion,
    FusionBurst,
    GlacioChafe,
    ElectroFlare,
    GlacioBite,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct CombatTable {
    pub mechanic: Mechanic,
    /// Base damage points by attacker level.
    pub damage_by_level: HashMap<u8, f64>,
    /// Percent by stack count (raw value divided by 100). Empty for stack-independent damage.
    pub multiplier_pct_by_stacks: HashMap<u8, f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct Enemy {
    pub id: String,
    pub level: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub class: Option<EnemyClass>,
    pub resistances_pct: HashMap<Element, f64>,
    /// DEF points. Absence requests the documented scenario fallback.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enemy_base_def: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum EnemyClass {
    Common,
    Elite,
    Overlord,
    Calamity,
}
