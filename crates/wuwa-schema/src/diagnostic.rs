//! Planner inputs. Only the sections selected for an action cross the boundary.
use crate::{
    Bottleneck, ConveneState, ExactTuning, FullTuning, ItemMove, Loadout, StatKey, StatRoll,
    TuningVerdict,
    account::observed,
    bundle::{entities::Element, upgrade_costs::UpgradeTarget},
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use ts_rs::TS;
use uuid::Uuid;

pub const DIAGNOSTIC_SCHEMA_VERSION: u32 = 1;

pub fn validate_diagnostic_json(json: &str) -> Result<AccountDiagnostic, crate::ValidationError> {
    let value: serde_json::Value = crate::sync::decode(json)?;
    // Serde also reads structs from arrays, by position.
    for (path, part) in [("$", Some(&value)), ("coverage", value.get("coverage"))] {
        if part.is_some_and(|p| !p.is_object()) {
            return Err(crate::validation::invalid(path, "Expected an object"));
        }
    }
    let diagnostic: AccountDiagnostic = crate::sync::decode(json)?;
    if diagnostic.schema_version != DIAGNOSTIC_SCHEMA_VERSION {
        return Err(crate::ValidationError {
            code: crate::ValidationCode::UnsupportedSchemaVersion,
            path: "schemaVersion".into(),
            message: "Unsupported diagnostic schema version".into(),
        });
    }
    Ok(diagnostic)
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct AccountDiagnostic {
    pub schema_version: u32,
    pub patch: String,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub active_endgame: Option<ActiveEndgame>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub squad_diagnostics: Option<Vec<SquadDiagnostic>>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub top_unrolled_echo_candidates: Option<Vec<EchoCandidate>>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub waveplate_roi_ranking: Option<Vec<WaveplateRank>>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub convene_state: Option<Vec<ConveneState>>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub budget: Option<WaveplateBudget>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub confirmed_banners: Option<Vec<ConfirmedBanner>>,
    pub coverage: DiagnosticCoverage,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub roster: Option<DiagnosticRoster>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub builds: Option<Vec<DiagnosticBuild>>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub relevant_meta_guides: Option<Vec<MetaGuide>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct DiagnosticCoverage {
    pub unknown_fields: Vec<String>,
    pub pools_with_gaps: Vec<u8>,
    pub unknown_materials: Vec<u32>,
    pub truncated_fields: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct DiagnosticRoster {
    pub owned_ids: Vec<u32>,
    pub target_ids: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct DiagnosticBuild {
    pub resonator_id: u32,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub level: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub resonance_chain: Option<u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub weapon_id: Option<u32>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub weapon_rank: Option<u8>,
    pub sonatas: BTreeMap<u16, u8>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub main_echo_id: Option<u32>,
    pub final_stats: Vec<StatRoll>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub scenario_id: Option<String>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub dps: Option<f64>,
    pub unknown_fields: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "outcome", rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub enum MultiTeamResult {
    #[serde(rename_all = "camelCase")]
    Found {
        weighted_dps: f64,
        squads: Vec<SquadDiagnostic>,
        loadouts: Vec<Loadout>,
    },
    #[serde(rename_all = "camelCase")]
    NothingFoundWithinShortlist {
        search_limits: SearchLimits,
    },
    // No legal assignment exists for this squad.
    Infeasible {
        team: Vec<u32>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct SquadDiagnostic {
    pub team: Vec<u32>,
    // Both are null without a complete current build.
    #[serde(deserialize_with = "Deserialize::deserialize")]
    pub current_dps: Option<f64>,
    #[serde(deserialize_with = "Deserialize::deserialize")]
    pub dps_gain_pct: Option<f64>,
    pub optimal_conflict_free_dps: f64,
    pub stage_buffs_not_calculated: bool,
    pub bottlenecks: Vec<Bottleneck>,
    pub recommended_swaps: Vec<ItemMove>,
    pub search_limits: SearchLimits,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct SearchLimits {
    pub exhaustive: bool,
    pub shortlist_size: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct EchoCandidate {
    pub instance_id: Uuid,
    pub sonata: u16,
    pub level: u8,
    pub best_fit: u32,
    #[serde(deserialize_with = "Deserialize::deserialize")]
    pub verdict: Option<TuningVerdict>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    #[ts(optional)]
    pub locked: Option<bool>,
    pub next_tune: ExactTuning,
    pub full_tuning: FullTuning,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct WaveplateRank {
    pub rank: u32,
    pub action: UpgradeTarget,
    pub dps_gain_per60_wp: f64,
    pub remaining_waveplates: u32,
    pub deterministic: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct WaveplateBudget {
    pub waveplates_per_day: u32,
    pub days: u32,
    pub schedule: Vec<ScheduledUpgrade>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ScheduledUpgrade {
    pub day: u32,
    pub action: UpgradeTarget,
    pub waveplates: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TimeBasis {
    Utc,
    Server,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ConfirmedBanner {
    pub card_pool_type: u8,
    pub featured_ids: Vec<u32>,
    #[ts(type = "number")]
    pub starts_at: i64,
    pub starts_basis: TimeBasis,
    #[ts(type = "number")]
    pub ends_at: i64,
    pub ends_basis: TimeBasis,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Banner {
    #[serde(flatten)]
    pub banner: ConfirmedBanner,
    pub patch_version: String,
    pub source_url: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum EndgameMode {
    TowerOfAdversity,
    WhimperingWastes,
    DoubledPawnsMatrix,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct EndgameCycle {
    pub mode: EndgameMode,
    pub cycle_id: String,
    #[ts(type = "number")]
    pub starts_at: i64,
    pub starts_basis: TimeBasis,
    #[ts(type = "number")]
    pub ends_at: i64,
    pub ends_basis: TimeBasis,
    #[serde(with = "encoded")]
    #[ts(type = "string")]
    pub buffs_json: Vec<String>,
    #[serde(with = "encoded")]
    #[ts(type = "string")]
    pub stages_json: BTreeMap<String, CycleStage>,
}

/// Only the highest-HP enemy goes to the solver. Keep the others for display.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct CycleStage {
    #[serde(flatten)]
    pub primary: EndgameStage,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub other_enemies: Option<BTreeMap<String, EndgameStage>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct ActiveEndgame {
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub tower_of_adversity: Option<ActiveCycle>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub whimpering_wastes: Option<ActiveCycle>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub doubled_pawns_matrix: Option<ActiveCycle>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ActiveCycle {
    #[ts(type = "number")]
    pub cycle_ends_at: i64,
    pub hazard_buffs: Vec<String>,
    pub stage_resistances: BTreeMap<String, EndgameStage>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct EndgameStage {
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub enemy_level: Option<u16>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub resistances: Option<HashMap<Element, f64>>,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub enemy_base_def: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum GuideSource {
    BuildDb,
    Prydwen,
    Tethys,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct MetaGuide {
    pub resonator_slug: String,
    pub source: GuideSource,
    pub patch_version: String,
    #[ts(type = "number")]
    pub scraped_at: i64,
    pub recommended_sets: Vec<String>,
    pub er_threshold: f64,
    pub substat_priority: Vec<StatKey>,
    pub top_weapons: Vec<GuideWeapon>,
    pub synergies: Vec<String>,
    pub tier_ratings: TierRatings,
    #[serde(
        default,
        deserialize_with = "observed",
        skip_serializing_if = "Option::is_none"
    )]
    pub summary_notes: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct GuideWeapon {
    pub slug: String,
    pub relative_pct: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct TierRatings {
    pub endgame: String,
    pub whimpering_wastes: String,
    pub value: String,
}

// Convex stores JSON strings. Decode at the boundary so ingestion and the planner share the stage type.
mod encoded {
    use serde::{Deserialize, Deserializer, Serialize, Serializer, de::DeserializeOwned};

    pub fn serialize<T: Serialize, S: Serializer>(
        value: &T,
        serializer: S,
    ) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&serde_json::to_string(value).map_err(serde::ser::Error::custom)?)
    }

    pub fn deserialize<'de, T: DeserializeOwned, D: Deserializer<'de>>(
        deserializer: D,
    ) -> Result<T, D::Error> {
        serde_json::from_str(&String::deserialize(deserializer)?).map_err(serde::de::Error::custom)
    }
}
