use super::*;
use sha2::{Digest, Sha256};
use wuwakit_schema::{
    StatKey::*,
    bundle::{
        resonator_defaults::{DefaultScore, ResonatorDefault},
        scenarios::{HitReference, Scenario, ScenarioHit},
    },
    validate_wos_json,
};
use wuwakit_solver::tuning::{Method, Plan as TunePlan, tune};

fn bundle() -> GameDataBundle {
    let mut b: GameDataBundle =
        serde_json::from_str(include_str!("../../../../tests/golden/bundle/valid.json")).unwrap();
    let items = b.entities.items;
    (b.entities, b.echo_tables.main_stats) =
        serde_json::from_str(include_str!("../../../wuwa-formulas/tests/kits/patch.json")).unwrap();
    b.entities.echoes.retain(|e| e.id == 6_000_164);
    b.entities.items = items;
    let step = &mut b.upgrade_costs.steps[0];
    step.target = wuwakit_schema::bundle::upgrade_costs::UpgradeTarget::Forte {
        resonator_id: 1306,
        forte: wuwakit_schema::bundle::entities::Forte::Normal,
        to_level: 10,
    };
    step.exp = 0;
    step.shell_credits = 0;
    step.materials[0].quantity = 12;
    b.upgrade_costs.synthesis.clear();
    b.upgrade_costs.exp_items.clear();
    b.convene.standard_five_stars.clear();
    let tiers = &b.echo_tables.substats[0];
    b.echo_tables.substats = [
        AtkFlat,
        DefFlat,
        CritRate,
        CritDmg,
        HpFlat,
        DefPct,
        EnergyRegen,
        HpPct,
        AtkPct,
        SkillDmg,
        BasicDmg,
        HeavyDmg,
        LiberationDmg,
    ]
    .map(|key| {
        let mut row = tiers.clone();
        row.key = key;
        row
    })
    .into();
    b.scenarios.clear();
    b.resonator_defaults.clear();
    let mut team = Scenario {
        id: "team".into(),
        enemy_id: "dummy".into(),
        duration_seconds: 7.5,
        resonator_ids: vec![],
        hits: vec![],
    };
    for r in &b.entities.resonators {
        let hit = ScenarioHit {
            resonator_id: r.id,
            hit: HitReference::Resonator {
                hit_id: r.hits[0].id,
            },
            count: 1,
            active_buffs: vec![],
        };
        team.resonator_ids.push(r.id);
        team.hits.push(hit.clone());
        b.scenarios.push(Scenario {
            id: r.entity.slug.clone(),
            enemy_id: team.enemy_id.clone(),
            duration_seconds: 2.5,
            resonator_ids: vec![r.id],
            hits: vec![hit],
        });
        b.resonator_defaults.push(ResonatorDefault {
            resonator_id: r.id,
            scenario_id: r.entity.slug.clone(),
            energy_regen_floor_pct: 0.,
            crit_rate_floor_pct: 0.,
            score: DefaultScore::OwnDps {},
            required_sonata_id: None,
        });
    }
    b.scenarios.push(team);
    validate_bundle(&b).unwrap();
    b
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
pub fn parity_bundle() -> String {
    serde_json::to_string(&bundle()).unwrap()
}

fn snapshot(bundle: &GameDataBundle, account: &str) -> SolverSnapshot {
    let doc = validate_wos_json(account).unwrap();
    let snapshot = SolverSnapshot::build(&doc, bundle, &[1306, 1204, 1503]).unwrap();
    assert!(snapshot.unknown_fields.is_empty());
    snapshot
}

// Advice exposes aggregates only. Hash every ordered draw, including its roll values.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn sampled_draws(account: &str, request: &str) -> String {
    let b = bundle();
    let s = snapshot(&b, account);
    let SolverRequest::Tune { instance_id, .. } = serde_json::from_str(request).unwrap() else {
        panic!("expected tune")
    };
    let echo = s
        .echoes
        .iter()
        .find(|e| e.instance_id == instance_id)
        .unwrap();
    let samples = tune(
        echo,
        &b.echo_tables,
        &b.upgrade_costs.exp_items,
        TunePlan::Full,
    )
    .unwrap();
    assert_eq!(samples.method, Method::Sampled);
    let mut hash = Sha256::new();
    for sample in samples.outcomes {
        hash.update(serde_json::to_vec(sample.rolls()).unwrap());
    }
    use std::fmt::Write;
    let mut digest = String::new();
    for byte in hash.finalize() {
        write!(digest, "{byte:02x}").unwrap();
    }
    digest
}

#[cfg(not(target_arch = "wasm32"))]
pub fn native_results() -> serde_json::Value {
    use serde_json::{Value, json};
    let bundle = Rc::new(bundle());
    let account = include_str!("account.json");
    let snapshot = Rc::new(snapshot(&bundle, account));
    let requests: serde_json::Map<String, Value> =
        serde_json::from_str(include_str!("requests.json")).unwrap();
    let mut results = json!({});
    for (name, request) in requests {
        if name == "sampled" {
            results["draws"] = json!(sampled_draws(account, &request.to_string()));
        }
        let input = Inputs {
            bundle: bundle.clone(),
            snapshot: snapshot.clone(),
            account: Rc::new(validate_wos_json(account).unwrap()),
            request: serde_json::from_value(request).unwrap(),
        };
        results[name] = match input.prepare().unwrap() {
            Plan::Teams(teams) => {
                let squads: Vec<_> = teams.iter().map(TeamInput::squad).collect();
                json!(
                    MultiSearch::new(&bundle, &snapshot, &squads)
                        .unwrap()
                        .finish()
                        .unwrap()
                )
            }
            Plan::Bottlenecks(team) => {
                json!(MultiSearch::bottlenecks(&bundle, &snapshot, &team.squad()).unwrap())
            }
            Plan::Farming(plan) => json!(plan.as_ref()),
            Plan::Converted(_) => unreachable!("converters run in Node"),
            Plan::Evaluate(builds, plan) => json!(plan.evaluate(&builds).unwrap()),
            Plan::Search(id, search, cap) => json!(
                wuwakit_solver::search::parallel(&bundle, &snapshot, id, &search, cap)
                    .unwrap()
                    .best()
            ),
            Plan::Tune(advice) => json!(advice.start().finish().unwrap()),
        };
    }
    results
}

// Keep integer IDs and counts exact, even when a one-unit change is below tolerance.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn parity_mismatch(expected: &str, actual: &str) -> Option<String> {
    use serde_json::Value;
    fn compare(path: &str, expected: &Value, actual: &Value) -> Option<String> {
        match (expected, actual) {
            (Value::Object(a), Value::Object(b))
                if a.len() == b.len() && a.keys().all(|k| b.contains_key(k)) =>
            {
                a.iter()
                    .find_map(|(k, v)| compare(&format!("{path}.{k}"), v, &b[k]))
            }
            (Value::Array(a), Value::Array(b)) if a.len() == b.len() => a
                .iter()
                .zip(b)
                .enumerate()
                .find_map(|(i, (a, b))| compare(&format!("{path}[{i}]"), a, b)),
            (Value::Number(a), Value::Number(b)) if a.is_f64() => {
                let (a, b) = (a.as_f64().unwrap(), b.as_f64().unwrap());
                ((a - b).abs() > 1e-4 * a.abs()).then(|| format!("{path}: expected {a}, got {b}"))
            }
            _ if expected == actual => None,
            _ => Some(format!("{path}: expected {expected}, got {actual}")),
        }
    }
    compare(
        "$",
        &serde_json::from_str(expected).unwrap(),
        &serde_json::from_str(actual).unwrap(),
    )
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[test]
fn native_parity() {
    let actual = native_results();
    if let Some(diff) = parity_mismatch(include_str!("expected.json"), &actual.to_string()) {
        panic!("{diff}");
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub fn native_diagnostics() -> serde_json::Value {
    use serde_json::{Value, json};
    let fixture: Value = serde_json::from_str(include_str!("diagnostic.json")).unwrap();
    let bundle = Rc::new(bundle());
    let account = Rc::new(validate_wos_json(&fixture["account"].to_string()).unwrap());
    let snapshot = Rc::new(snapshot(&bundle, &fixture["account"].to_string()));
    let mut results = diagnostic::Results::default();
    for job in fixture["jobs"].as_array().unwrap() {
        let input = Inputs {
            bundle: bundle.clone(),
            account: account.clone(),
            snapshot: snapshot.clone(),
            request: serde_json::from_value(job.clone()).unwrap(),
        };
        match input.prepare().unwrap() {
            Plan::Teams(teams) => {
                let squads: Vec<_> = teams.iter().map(TeamInput::squad).collect();
                results.teams = diagnostic::Teams::found(
                    &input.request,
                    MultiSearch::new(&bundle, &snapshot, &squads)
                        .unwrap()
                        .finish()
                        .unwrap(),
                );
            }
            Plan::Farming(plan) => results.schedule = Some(plan),
            Plan::Tune(advice) => {
                let SolverRequest::Tune {
                    instance_id,
                    cost_limit,
                    shortlist,
                } = input.request
                else {
                    unreachable!()
                };
                results.settings = Some((cost_limit, shortlist));
                results
                    .tuning
                    .insert(instance_id, advice.start().finish().unwrap());
            }
            _ => unreachable!(),
        }
    }
    let card = validate_wos_json(&fixture["card"].to_string()).unwrap();
    let partial = SolverSnapshot::build(&card, &bundle, &[]).unwrap();
    let mut output = json!({});
    for (name, action) in fixture["actions"].as_object().unwrap() {
        let (doc, snap) = if name == "card" {
            (&card, &partial)
        } else {
            (account.as_ref(), snapshot.as_ref())
        };
        let request = serde_json::from_value(action.clone()).unwrap();
        let value = results.project(&bundle, doc, snap, request).unwrap();
        output[name] = json!(value);
    }
    output
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[test]
fn diagnostic_goldens() {
    let actual = native_diagnostics();
    for (name, value) in actual.as_object().unwrap() {
        let expected = std::fs::read_to_string(format!(
            "{}/tests/parity/diagnostic/{name}.json",
            env!("CARGO_MANIFEST_DIR")
        ))
        .unwrap();
        wuwakit_schema::validate_diagnostic_json(&expected).unwrap();
        let json = value.to_string();
        if let Some(diff) = parity_mismatch(&expected, &json) {
            panic!("{name} {diff}");
        }
        assert!(json.len() < 4500 * 4);
        for private in [
            "player_id",
            "token",
            "private-",
            "12345678",
            "pullHash",
            "rawServerTime",
            "pulledAt",
            "timeOrdinal",
            "serverRegion",
            "qualityLevel",
            "resourceId",
            "pulls",
        ] {
            assert!(!json.contains(private), "{name} included {private}");
        }
    }
}
