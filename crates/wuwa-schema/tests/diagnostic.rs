use serde_json::{Value, json};
use std::collections::BTreeSet;
use wuwakit_schema::{
    AccountDiagnostic, Banner, DIAGNOSTIC_SCHEMA_VERSION, EndgameCycle, MetaGuide, parse_bundle,
};

const COMPLETE: &str = include_str!("../../../tests/golden/diagnostic/complete.json");

fn golden() -> Value {
    serde_json::from_str(COMPLETE).unwrap()
}

fn round_trip(value: &Value) -> AccountDiagnostic {
    let diagnostic: AccountDiagnostic = serde_json::from_value(value.clone()).unwrap();
    assert_eq!(json!(diagnostic), *value);
    diagnostic
}

fn paths(value: &Value, parent: &str, found: &mut BTreeSet<String>) {
    match value {
        Value::Array(items) => {
            for item in items {
                paths(item, parent, found);
            }
        }
        Value::Object(fields) => {
            for (key, value) in fields {
                let key = match parent.rsplit('.').next() {
                    Some("stageResistances" | "resistances" | "sonatas") => "*",
                    _ => key,
                };
                let mut path = format!("{parent}.{key}");
                if value.is_array() {
                    path.push_str("[]");
                }
                found.insert(path.clone());
                paths(value, &path, found);
            }
        }
        _ => {}
    }
}

#[test]
fn golden_paths_match_planner_table() {
    let table = include_str!("../../../docs/web/planner.md")
        .split_once("### Field paths")
        .unwrap()
        .1
        .split_once("## Guided actions")
        .unwrap()
        .0;
    let mut documented = BTreeSet::new();
    for row in table.lines().filter(|line| line.starts_with("| ")).skip(2) {
        let (parents, keys) = row.trim_matches('|').split_once('|').unwrap();
        for parent in parents.trim().split(", ") {
            let parent = parent.trim_matches('`');
            let prefix = if parent == "$" {
                "$".to_owned()
            } else {
                format!("$.{parent}")
            };
            for key in keys.trim().split(", ") {
                documented.insert(format!("{prefix}.{}", key.trim_matches('`')));
            }
        }
    }
    let mut actual = BTreeSet::new();
    paths(&golden(), "$", &mut actual);
    assert_eq!(actual, documented);
}

#[test]
fn unknown_lock_is_absent() {
    let mut value = golden();
    let candidate = &mut value["topUnrolledEchoCandidates"][0];
    candidate.as_object_mut().unwrap().remove("locked");
    assert_eq!(
        round_trip(&value).top_unrolled_echo_candidates.unwrap()[0].locked,
        None
    );
    value["topUnrolledEchoCandidates"][0]["locked"] = Value::Null;
    assert!(serde_json::from_value::<AccountDiagnostic>(value).is_err());
}

#[test]
fn unknown_guarantee_is_null() {
    let mut value = golden();
    assert_eq!(
        round_trip(&value).convene_state.unwrap()[0].guaranteed,
        None
    );
    value["conveneState"][0]
        .as_object_mut()
        .unwrap()
        .remove("guaranteed");
    assert!(serde_json::from_value::<AccountDiagnostic>(value).is_err());
}

#[test]
fn omitted_sections_differ_from_empty_lists() {
    let mut value = golden();
    value
        .as_object_mut()
        .unwrap()
        .retain(|k, _| matches!(k.as_str(), "schemaVersion" | "patch" | "coverage"));
    assert_eq!(round_trip(&value).confirmed_banners, None);
    value["confirmedBanners"] = json!([]);
    assert_eq!(round_trip(&value).confirmed_banners, Some(vec![]));
    value["confirmedBanners"] = Value::Null;
    assert!(serde_json::from_value::<AccountDiagnostic>(value).is_err());
}

#[test]
fn required_flags_and_nullable_values_cannot_be_omitted() {
    for path in [
        "/waveplateRoiRanking/0/deterministic",
        "/topUnrolledEchoCandidates/0/nextTune/estimated",
        "/topUnrolledEchoCandidates/0/fullTuning/estimated",
        "/topUnrolledEchoCandidates/0/verdict",
        "/conveneState/0/pityExact",
        "/squadDiagnostics/0/stageBuffsNotCalculated",
        "/squadDiagnostics/0/currentDps",
        "/squadDiagnostics/0/dpsGainPct",
        "/squadDiagnostics/0/recommendedSwaps/0/to",
    ] {
        let mut value = golden();
        let (parent, key) = path.rsplit_once('/').unwrap();
        value
            .pointer_mut(parent)
            .unwrap()
            .as_object_mut()
            .unwrap()
            .remove(key)
            .unwrap();
        assert!(
            serde_json::from_value::<AccountDiagnostic>(value).is_err(),
            "{path}"
        );
    }
}

#[test]
fn rejects_extra_fields_even_inside_flattened_results() {
    for (path, key) in [
        ("", "userId"),
        ("/builds/0", "playerId"),
        ("/squadDiagnostics/0", "rawLog"),
        ("/topUnrolledEchoCandidates/0/nextTune", "apiKey"),
        ("/confirmedBanners/0", "sourceUrl"),
        ("/relevantMetaGuides/0", "token"),
    ] {
        let mut value = golden();
        value.pointer_mut(path).unwrap()[key] = json!("marker");
        assert!(
            serde_json::from_value::<AccountDiagnostic>(value).is_err(),
            "{path}/{key}"
        );
    }
}

#[test]
fn sample_rows_supply_the_public_sections() {
    let diagnostic = round_trip(&golden());
    let guides: Vec<MetaGuide> = serde_json::from_str(include_str!(
        "../../../tests/golden/diagnostic/meta-guides.json"
    ))
    .unwrap();
    let banners: Vec<Banner> = serde_json::from_str(include_str!(
        "../../../tests/golden/diagnostic/banners.json"
    ))
    .unwrap();
    let cycles: Vec<EndgameCycle> = serde_json::from_str(include_str!(
        "../../../tests/golden/diagnostic/endgame-cycles.json"
    ))
    .unwrap();
    assert_eq!(guides.len(), 3);
    assert_eq!(diagnostic.relevant_meta_guides.unwrap(), guides[..1]);
    assert_eq!(
        diagnostic.confirmed_banners.unwrap(),
        [banners[0].banner.clone()]
    );
    assert_eq!(banners[0].patch_version, diagnostic.patch);
    let active = diagnostic.active_endgame.unwrap();
    assert_eq!(cycles.len(), 3);
    for row in cycles {
        use wuwakit_schema::EndgameMode::*;
        let cycle = match row.mode {
            TowerOfAdversity => &active.tower_of_adversity,
            WhimperingWastes => &active.whimpering_wastes,
            DoubledPawnsMatrix => &active.doubled_pawns_matrix,
        }
        .as_ref()
        .unwrap();
        assert_eq!(row.ends_at, cycle.cycle_ends_at);
        assert_eq!(row.stages_json.len(), cycle.stage_resistances.len());
        for (id, stage) in row.stages_json {
            assert_eq!(stage.primary, cycle.stage_resistances[&id]);
        }
        assert_eq!(row.buffs_json, cycle.hazard_buffs);
    }
}

#[test]
fn golden_uses_bundle_catalog_and_consistent_synthetic_results() {
    let bundle = parse_bundle(include_str!("../../../tests/golden/bundle/valid.json")).unwrap();
    let d = round_trip(&golden());
    assert_eq!(d.schema_version, DIAGNOSTIC_SCHEMA_VERSION);
    assert_eq!(d.patch, bundle.patch);
    let catalog = &bundle.entities;
    let roster = d.roster.unwrap();
    let banner = &d.confirmed_banners.unwrap()[0];
    for id in roster
        .owned_ids
        .iter()
        .chain(&roster.target_ids)
        .chain(&banner.featured_ids)
    {
        assert!(catalog.resonators.iter().any(|r| r.id == *id));
    }
    assert_eq!(
        banner.card_pool_type,
        d.convene_state.unwrap()[0].card_pool_type
    );
    assert!(
        bundle
            .convene
            .pools
            .iter()
            .any(|p| p.card_pool_type == banner.card_pool_type)
    );
    let build = &d.builds.unwrap()[0];
    assert!(
        catalog
            .weapons
            .iter()
            .any(|w| Some(w.id) == build.weapon_id)
    );
    assert!(
        catalog
            .echoes
            .iter()
            .any(|e| Some(e.id) == build.main_echo_id)
    );
    assert!(
        bundle
            .scenarios
            .iter()
            .any(|s| Some(&s.id) == build.scenario_id.as_ref()
                && s.resonator_ids.contains(&build.resonator_id))
    );
    let squad = &d.squad_diagnostics.unwrap()[0];
    assert_eq!(squad.team, [build.resonator_id]);
    assert_eq!(build.dps, squad.current_dps);
    assert_eq!(
        squad.optimal_conflict_free_dps,
        squad.current_dps.unwrap() * (1.0 + squad.dps_gain_pct.unwrap() / 100.0)
    );
    let candidate = &d.top_unrolled_echo_candidates.unwrap()[0];
    assert!(catalog.sonatas.iter().any(|s| s.id == candidate.sonata));
    assert!(build.sonatas.contains_key(&candidate.sonata));
    assert_eq!(candidate.best_fit, build.resonator_id);
    let rank = &d.waveplate_roi_ranking.unwrap()[0];
    assert!(
        bundle
            .upgrade_costs
            .steps
            .iter()
            .any(|step| step.target == rank.action)
    );
    let budget = d.budget.unwrap();
    assert!(budget.schedule.iter().all(|step| step.action == rank.action
        && step.day <= budget.days
        && step.waveplates <= budget.waveplates_per_day));
    assert_eq!(
        budget
            .schedule
            .iter()
            .map(|step| step.waveplates)
            .sum::<u32>(),
        rank.remaining_waveplates
    );
}

#[test]
fn diagnostic_version_is_checked_independently() {
    use wuwakit_schema::{ValidationCode, validate_diagnostic_json};
    validate_diagnostic_json(COMPLETE).unwrap();
    let mut value = golden();
    value["schemaVersion"] = json!(DIAGNOSTIC_SCHEMA_VERSION + 1);
    let error = validate_diagnostic_json(&value.to_string()).unwrap_err();
    assert_eq!(error.code, ValidationCode::UnsupportedSchemaVersion);
    assert_eq!(error.path, "schemaVersion");
}

#[test]
fn coverage_must_be_an_object() {
    use wuwakit_schema::{ValidationCode, validate_diagnostic_json};
    let planner = json!({"waveplatesPerDay": 1, "days": 1, "schedule": []});
    for value in [
        json!({"schemaVersion": 1, "patch": "4.0", "coverage": [[], [], [], []]}),
        // The whole document by position.
        json!([1, "4.0", {}, [], [], [], [], planner, [], [[], [], [], []]]),
    ] {
        let error = validate_diagnostic_json(&value.to_string()).unwrap_err();
        assert_eq!(error.code, ValidationCode::InvalidField);
    }
}

#[test]
fn cycle_json_allows_missing_enemy_data_but_rejects_unknown_fields() {
    let mut rows: Value = serde_json::from_str(include_str!(
        "../../../tests/golden/diagnostic/endgame-cycles.json"
    ))
    .unwrap();
    let row = &mut rows[1];
    row["stagesJson"] = json!(r#"{"demo":{}}"#);
    let cycle: EndgameCycle = serde_json::from_value(row.clone()).unwrap();
    assert_eq!(cycle.stages_json["demo"].primary.enemy_level, None);
    assert_eq!(cycle.stages_json["demo"].primary.resistances, None);
    assert_eq!(json!(cycle), *row);
    row["stagesJson"] = json!(r#"{"demo":{"rawLog":"marker"}}"#);
    assert!(serde_json::from_value::<EndgameCycle>(row.clone()).is_err());
}

#[test]
fn secondary_enemies_are_kept_for_display() {
    let stage: wuwakit_schema::CycleStage = serde_json::from_value(json!({
        "enemyLevel": 70, "resistances": {"electro": 60.0},
        "otherEnemies": {"scout": {"enemyLevel": 65}}
    }))
    .unwrap();
    assert_eq!(stage.primary.enemy_level, Some(70));
    assert_eq!(stage.other_enemies.unwrap()["scout"].enemy_level, Some(65));
}

#[test]
fn multi_team_outcomes_round_trip() {
    let mut squad = golden()["squadDiagnostics"][0].clone();
    squad["currentDps"] = Value::Null;
    squad["dpsGainPct"] = Value::Null;
    for value in [
        json!({"outcome": "found", "weightedDps": 1.5, "squads": [squad], "loadouts": []}),
        json!({"outcome": "nothingFoundWithinShortlist",
            "searchLimits": {"exhaustive": false, "shortlistSize": 64}}),
        json!({"outcome": "infeasible", "team": [1306, 1204]}),
    ] {
        let result: wuwakit_schema::MultiTeamResult =
            serde_json::from_value(value.clone()).unwrap();
        assert_eq!(json!(result), value);
    }
}
