use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Loadout {
    pub resonator_id: u32,
    pub weapon_instance_id: Uuid,
    // Slot 1 (the first entry) is the main Echo.
    pub echo_instance_ids: [Option<Uuid>; 5],
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "outcome",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum BuildResult {
    Found {
        loadout: Loadout,
        proposed_dps: f64,
        // Null without a complete current build.
        current: Option<CurrentBuild>,
        shortlist_truncated: bool,
    },
    NothingFoundWithinShortlist {},
    Infeasible {},
    UnsupportedResonator {},
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct CurrentBuild {
    pub current_dps: f64,
    // Null when the current DPS is zero.
    #[serde(deserialize_with = "Deserialize::deserialize")]
    pub dps_gain_pct: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ItemKind {
    Echo,
    Weapon,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ItemMove {
    pub item_kind: ItemKind,
    pub instance_id: Uuid,
    // A null owner represents the bag. An absent source owner is unknown.
    #[serde(
        default,
        deserialize_with = "crate::account::observed",
        skip_serializing_if = "Option::is_none"
    )]
    #[ts(optional)]
    pub from: Option<Option<u32>>,
    #[serde(deserialize_with = "Deserialize::deserialize")]
    pub to: Option<u32>,
    // Only equipped Echoes have a destination slot. Slot 1 is the main Echo.
    #[serde(
        default,
        deserialize_with = "crate::account::observed",
        skip_serializing_if = "Option::is_none"
    )]
    #[ts(optional)]
    pub to_slot: Option<u8>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "issue",
    rename_all = "SCREAMING_SNAKE_CASE",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum Bottleneck {
    ErShortfall {
        resonator: u32,
        current: f64,
        target: f64,
    },
    SuboptimalWeaponAssignment {
        resonator: u32,
        instance_id: Uuid,
        delta_pct: f64,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
pub enum TuningVerdict {
    Keep,
    RollNext,
    Trash,
}

// Serde's enum tags are strings. The planner discriminates on boolean literals.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "bool", into = "bool")]
pub struct Flag<const VALUE: bool>;

impl<const VALUE: bool> TryFrom<bool> for Flag<VALUE> {
    type Error = &'static str;

    fn try_from(value: bool) -> Result<Self, Self::Error> {
        (value == VALUE)
            .then_some(Self)
            .ok_or("unexpected tuning flag")
    }
}

impl<const VALUE: bool> From<Flag<VALUE>> for bool {
    fn from(_: Flag<VALUE>) -> Self {
        VALUE
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct TuningCost {
    pub expected_tuners: u32,
    pub expected_echo_exp: u32,
    pub echo_exp_estimated: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(untagged, rename_all_fields = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub enum ExactTuning {
    NoBaseline {
        #[ts(type = "true")]
        no_baseline: Flag<true>,
        #[ts(type = "false")]
        estimated: Flag<false>,
        shortlist_truncated: bool,
        #[serde(flatten)]
        cost: TuningCost,
    },
    WithBaseline {
        #[ts(type = "false")]
        no_baseline: Flag<false>,
        #[ts(type = "false")]
        estimated: Flag<false>,
        upgrade_probability: f64,
        expected_gain_pct: f64,
        shortlist_truncated: bool,
        #[serde(flatten)]
        cost: TuningCost,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(untagged, rename_all_fields = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub enum FullTuning {
    Exact(ExactTuning),
    Estimated {
        #[ts(type = "false")]
        no_baseline: Flag<false>,
        #[ts(type = "true")]
        estimated: Flag<true>,
        upgrade_probability: f64,
        upgrade_probability_standard_error: f64,
        expected_gain_pct: f64,
        expected_gain_pct_standard_error: f64,
        shortlist_truncated: bool,
        #[serde(flatten)]
        cost: TuningCost,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ResonatorTuning {
    pub resonator_id: u32,
    pub next_tune: ExactTuning,
    pub full_tuning: FullTuning,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "outcome",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum TuningResult {
    Advice {
        instance_id: Uuid,
        // Supported Resonators only, best first.
        fits: Vec<ResonatorTuning>,
        verdict: Option<TuningVerdict>,
    },
    FullyTuned {},
    NoTuningData {},
}

/// One substat of a proposed Echo and its place among the legal values.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct EchoRollQuality {
    pub key: crate::StatKey,
    pub value: f64,
    /// Null when the value has no matching legal tier.
    pub tier: Option<RollTier>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct RollTier {
    /// One-based position among the legal values.
    pub position: usize,
    pub total: usize,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct EchoRolls {
    pub instance_id: Uuid,
    pub echo_id: u32,
    pub rolls: Vec<EchoRollQuality>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ScenarioResult {
    pub resonator_id: u32,
    pub score: f64,
    pub team_dps: f64,
    pub hits: Vec<ScenarioDamage>,
    pub skills: Vec<SkillDamage>,
    pub resonators: Vec<ResonatorDamage>,
    pub missing_builds: Vec<u32>,
    // Entries of an Echo that is not in the main slot. They add no damage.
    pub skipped_echo_entries: Vec<usize>,
    // Effects that did not change the entry's own hit. Its extra hits are not listed.
    pub skipped_effects: Vec<SkippedEffect>,
    pub stage_buffs_not_calculated: bool,
    pub used_default_enemy_base_def: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ScenarioDamage {
    pub entry_index: usize,
    pub resonator_id: u32,
    #[ts(type = "number")]
    pub hit_id: u64,
    pub count: u32,
    // Expected damage of one occurrence.
    pub expected: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct SkillDamage {
    pub resonator_id: u32,
    pub skill: ScenarioSkill,
    pub damage: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ResonatorDamage {
    pub resonator_id: u32,
    pub damage: f64,
    pub dps: f64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct SkippedEffect {
    pub entry_index: usize,
    pub provider: u32,
    pub effect_id: String,
    pub reason: EffectSkip,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum EffectSkip {
    MissingSource,
    Inactive,
    WrongTarget,
    WrongScope,
    Unsupported,
    MissingProviderBuild,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    content = "value",
    rename_all = "snake_case",
    deny_unknown_fields
)]
#[ts(export)]
pub enum ScenarioSkill {
    Forte(crate::bundle::entities::Forte),
    Category(crate::bundle::entities::DamageCategory),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct TuningOdds {
    pub next_tune: TuningOddsPlan,
    pub all_remaining: TuningOddsPlan,
}

/// Probabilities are fractions. Costs assume zero EXP toward the next level.
/// Shell Credits are null when the bundle has no consistent price for Echo EXP.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct TuningOddsPlan {
    pub at_least_one: f64,
    pub all: f64,
    pub tuners: u32,
    #[ts(type = "number")]
    pub estimated_exp: u64,
    #[ts(type = "number | null")]
    pub estimated_shell_credits: Option<u64>,
}
