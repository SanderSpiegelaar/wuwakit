use super::entities::DamageCategory;
use crate::StatKey;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct CombatEffect {
    /// Unique across the patch, including all equipment.
    pub id: String,
    pub label: String,
    pub source: EffectSource,
    pub target: EffectTarget,
    pub max_stacks: u16,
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
    Outro {},
    Weapon {},
    Sonata {
        pieces: u8,
    },
    MainSlot {
        rarity: u8,
    },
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
        default_stacks: u16,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ActiveBuff {
    pub effect_id: String,
    pub provider_resonator_id: u32,
    /// Zero disables a conditional default on this hit.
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
        cap_pct: f64,
    },
    /// Reuse the provider's damage row, including its category and Forte levels.
    ExtraHits {
        #[ts(type = "number")]
        hit_id: u64,
        count: u32,
        damage_reduction_pct: f64,
    },
    Unsupported {
        text: String,
        reason: String,
    },
}
