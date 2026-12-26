use super::entities::Forte;
use crate::MaterialBalance;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct UpgradeCosts {
    pub steps: Vec<UpgradeCost>,
    pub synthesis: Vec<SynthesisRecipe>,
    pub exp_items: Vec<ExpItem>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct UpgradeCost {
    pub target: UpgradeTarget,
    pub materials: Vec<MaterialBalance>,
    pub exp: u32,
    pub shell_credits: u32,
}

#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum UpgradeTarget {
    ResonatorLevel {
        resonator_id: u32,
        to_level: u8,
    },
    ResonatorAscension {
        resonator_id: u32,
        to_ascension: u8,
    },
    WeaponLevel {
        weapon_id: u32,
        to_level: u8,
    },
    WeaponAscension {
        weapon_id: u32,
        to_ascension: u8,
    },
    Forte {
        resonator_id: u32,
        forte: Forte,
        to_level: u8,
    },
    MinorNode {
        resonator_id: u32,
        /// Zero-based index in minorNodes.
        #[ts(type = "0 | 1 | 2 | 3 | 4 | 5 | 6 | 7")]
        node_index: u8,
    },
    InherentSkill {
        resonator_id: u32,
        /// Zero-based index in inherentSkills.
        #[ts(type = "0 | 1")]
        skill_index: u8,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct SynthesisRecipe {
    pub input_item_id: u32,
    pub input_count_per_output: u32,
    pub output_item_id: u32,
}

#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ExpKind {
    Resonator,
    Weapon,
    Echo,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct ExpItem {
    pub item_id: u32,
    pub kind: ExpKind,
    pub exp_per_item: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shell_credits_per_item: Option<u32>,
}
