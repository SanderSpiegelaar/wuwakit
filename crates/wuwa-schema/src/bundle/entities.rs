use super::effects::CombatEffect;
use crate::StatRoll;
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Entities {
    pub resonators: Vec<Resonator>,
    pub weapons: Vec<Weapon>,
    pub echoes: Vec<Echo>,
    pub sonatas: Vec<Sonata>,
    pub items: Vec<Item>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Entity {
    pub slug: String,
    /// Localized display names by locale.
    pub names: BTreeMap<String, String>,
    pub asset_keys: Vec<String>,
    pub effects: Vec<CombatEffect>,
}

#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum WeaponType {
    Broadblade,
    Sword,
    Pistols,
    Gauntlets,
    Rectifier,
}
#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Element {
    Glacio,
    Fusion,
    Electro,
    Aero,
    Spectro,
    Havoc,
}
#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Forte {
    Normal,
    Skill,
    Circuit,
    Liberation,
    Intro,
}
#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum DamageCategory {
    Basic,
    Heavy,
    Liberation,
    Intro,
    Skill,
    Echo,
    Outro,
    TuneRupture,
    Hack,
    TuneConcord,
}
#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ScalingStat {
    Atk,
    Hp,
    Def,
    EnergyRegen,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum HitKind {
    Damage {
        category: DamageCategory,
        element: Element,
    },
    // Braces make Serde reject extra fields in tagged variants.
    Healing {},
    Shield {},
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct Hit {
    #[ts(type = "number")]
    pub id: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forte: Option<Forte>,
    pub kind: HitKind,
    /// Coordinated attacks retain their own damage category (e.g. Liberation).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coordinated: Option<bool>,
    pub scaling_stat: ScalingStat,
    /// Index zero is Forte level one, or the single value for an unlevelled hit.
    pub levels: Vec<HitScaling>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct HitScaling {
    pub multiplier_pct: f64,
    /// Flat points of damage, healing or shielding.
    pub flat_points: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Resonator {
    pub id: u32,
    pub entity: Entity,
    pub weapon_type: WeaponType,
    pub element: Element,
    pub levels: Vec<ResonatorLevel>,
    /// Forte column order, lower node first.
    pub minor_nodes: [StatRoll; 8],
    pub hits: Vec<Hit>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ResonatorLevel {
    pub level: u8,
    pub ascension: u8,
    pub base_hp_points: f64,
    pub base_atk_points: f64,
    pub base_def_points: f64,
    pub crit_rate_pct: f64,
    pub crit_dmg_pct: f64,
    pub energy_regen_pct: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Weapon {
    pub id: u32,
    pub entity: Entity,
    pub weapon_type: WeaponType,
    pub rarity_stars: u8,
    pub levels: Vec<WeaponLevel>,
    pub passive_values_by_rank: [Vec<PassiveValue>; 5],
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct PassiveValue {
    /// Displayed units, so 12% is 12.
    pub value: f64,
    pub unit: PassiveUnit,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum PassiveUnit {
    Pct,
    Number,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct WeaponLevel {
    pub level: u8,
    pub ascension: u8,
    pub base_atk_points: f64,
    pub secondary_stat: StatRoll,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Echo {
    /// Base MonsterId, including for Phantom variants.
    pub id: u32,
    pub entity: Entity,
    #[ts(type = "1 | 3 | 4")]
    pub cost: u8,
    pub sonata_ids: Vec<u16>,
    pub hits_by_rarity: BTreeMap<u8, Vec<Hit>>,
    pub phantoms: Vec<Phantom>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Phantom {
    pub names: BTreeMap<String, String>,
    pub asset_keys: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Sonata {
    pub id: u16,
    pub entity: Entity,
    #[ts(type = "Array<1 | 2 | 3 | 5>")]
    pub piece_thresholds: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Item {
    pub id: u32,
    pub entity: Entity,
    pub acquisition: Acquisition,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum Acquisition {
    Free { reason: String },
    Waveplates {},
}
