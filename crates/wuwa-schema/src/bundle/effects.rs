use super::entities::DamageCategory;
use crate::StatKey;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct NodeStackLimit {
    pub node: u8,
    pub max_stacks: u16,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct CombatEffect {
    /// Unique across the patch, including all equipment.
    pub id: String,
    pub label: String,
    pub source: EffectSource,
    pub target: EffectTarget,
    pub max_stacks: u16,
    /// SOLV-04 clamps scenario stacks to the highest unlocked limit, starting at maxStacks.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_stacks_by_node: Option<Vec<NodeStackLimit>>,
    pub activation: Activation,
    pub effect: EffectKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
#[ts(export)]
pub enum EffectSource {
    ResonanceChain {
        node: u8,
    },
    /// One-based, in account inherentSkills order.
    InherentSkill {
        node: u8,
    },
    /// Ungated Forte, Liberation and other base-kit states.
    Kit {},
    Outro {},
    Weapon {},
    Sonata {
        pieces: u8,
    },
    MainSlot {},
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum EffectTarget {
    #[serde(rename = "self")]
    Wearer,
    Incoming,
    Team,
    /// On-field recipient of Empyrean Anthem.
    Active,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum Activation {
    Always {},
    /// The scenario supplies timing. Zero stacks means inactive.
    Conditional {
        condition: String,
        /// Applies when a scenario hit omits this effect.
        default_stacks: u16,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct ActiveBuff {
    pub effect_id: String,
    pub provider_resonator_id: u32,
    /// Required for a teammate's weapon (rank 1–5). The dealer can use its equipped rank.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_weapon_rank: Option<u8>,
    /// Zero disables a conditional default on this hit.
    pub stacks: u16,
    /// Stacks left when the provider has not unlocked an Inherent Skill that feeds them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub without_inherent_skill: Option<LockedStacks>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct LockedStacks {
    /// One-based, in account inherentSkills order.
    pub node: u8,
    pub stacks: u16,
}

/// Per stack, in displayed units (15% is 15).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
#[ts(export)]
pub enum EffectValue {
    Fixed {
        value: f64,
    },
    /// Zero-based slot in the equipped weapon's passiveValuesByRank[rank - 1].
    Passive {
        index: u16,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum DamageScope {
    All {},
    Category {
        category: DamageCategory,
    },
    Coordinated {},
    /// Named skills expand to their owner's individual damage rows.
    Hits {
        #[ts(type = "number[]")]
        hit_ids: Vec<u64>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum EffectKind {
    StatBonus {
        stat: StatKey,
        amount: EffectValue,
    },
    DamageBonus {
        scope: DamageScope,
        amount_pct: EffectValue,
    },
    MultiplierIncrease {
        #[ts(type = "number[]")]
        hit_ids: Vec<u64>,
        amount_pct: f64,
    },
    Deepen {
        scope: DamageScope,
        amount_pct: EffectValue,
    },
    DefIgnore {
        scope: DamageScope,
        amount_pct: EffectValue,
    },
    CritDmg {
        #[ts(type = "number[]")]
        hit_ids: Vec<u64>,
        amount_pct: f64,
    },
    CritOverflow {
        threshold_pct: f64,
        step_pct: f64,
        crit_dmg_per_step_pct: f64,
        /// Maximum Crit DMG gained, in percentage points.
        cap_pct: f64,
    },
    /// The target triggers the provider's damage row using the provider's stats and Forte levels.
    ExtraHits {
        #[ts(type = "number")]
        hit_id: u64,
        /// Extra hits per stack for the entire scenario entry, regardless of ScenarioHit.count.
        count: u32,
        damage_reduction_pct: f64,
    },
    Unsupported {
        text: String,
        reason: String,
    },
}
