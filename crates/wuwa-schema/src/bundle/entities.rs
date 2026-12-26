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
    /// SOLV-02 defines the entries. Reject unrecognized effects until then.
    pub effects: [(); 0],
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
}
#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ScalingStat {
    Atk,
    Hp,
    Def,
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
    Healing,
    Shield,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Hit {
    pub id: u32,
    pub forte: Forte,
    pub kind: HitKind,
    pub scaling_stat: ScalingStat,
    /// Index zero is Forte level one.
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
    pub base_stats: Vec<StatRoll>,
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
    /// Unmodified game parameters per rank (1–5), in the passive's own units.
    pub passive_values_by_rank: [Vec<f64>; 5],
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
    Waveplates,
}
