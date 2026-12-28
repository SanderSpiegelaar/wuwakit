use crate::{
    MaterialBalance, WaveplateBudget, WaveplateRank,
    bundle::upgrade_costs::{ExpKind, UpgradeTarget},
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use ts_rs::TS;

#[derive(Debug, Serialize, Deserialize, TS, PartialEq)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export, rename = "WaveplateCost")]
pub enum Cost {
    Estimated {
        #[ts(type = "number")]
        waveplates: u64,
    },
    NotRankable {
        missing_yields: Vec<MaterialBalance>,
        missing_exp: Option<(ExpKind, u32)>,
    },
}

#[derive(Debug, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, rename = "WaveplateEstimate")]
pub struct Estimate {
    pub cost: Cost,
    // Full bill before balances and synthesis, including EXP items and their fees.
    pub requirements: Vec<MaterialBalance>,
    // Activity ID to whole runs at the bundle's highest sourced SOL3 phase.
    #[ts(type = "Record<number, number>")]
    pub runs: BTreeMap<u32, u64>,
    pub also_needed: Vec<MaterialBalance>,
    pub assumed_zero: Vec<u32>,
}

#[derive(Debug, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, rename = "WaveplateUpgrade")]
pub struct Upgrade {
    pub resonator_id: u32,
    pub action: UpgradeTarget,
    pub gain_pct: Option<f64>,
    pub deterministic: bool,
    pub estimate: Estimate,
}

#[derive(Debug, Serialize, Deserialize, TS, PartialEq, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, rename = "WaveplateRanking")]
pub struct Ranking {
    pub current_dps: f64,
    pub ranked: Vec<Upgrade>,
    pub free: Vec<Upgrade>,
    // Missing yields, missing EXP, or a zero DPS denominator.
    pub unranked: Vec<Upgrade>,
    // Recompute after the prerequisite level, ascension or node is obtained.
    pub blocked: Vec<(u32, UpgradeTarget)>,
}

#[derive(Debug, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, rename = "WaveplateFarming")]
pub struct Farming {
    pub resonator_id: u32,
    pub runs: BTreeMap<u32, u32>,
}

#[derive(Debug, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, rename = "WaveplatePlan")]
pub struct Plan {
    pub upgrades: Ranking,
    pub ranking: Vec<WaveplateRank>,
    pub budget: WaveplateBudget,
    // Waveplates left on scheduled days. Other days retain the full budget.
    pub unassigned: BTreeMap<u32, u32>,
    // Activity IDs and run counts in the same order as budget.schedule.
    pub activities: Vec<Farming>,
    // Earlier steps can exhaust an unsourced balance.
    pub unavailable: Vec<(u32, UpgradeTarget, Estimate)>,
    // Later steps have no estimate in the initial ranking.
    #[serde(skip)]
    pub scheduled_assumed_zero: std::collections::BTreeSet<u32>,
}
