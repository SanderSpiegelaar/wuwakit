use serde_json::{Value, json};
use wuwakit_schema::{GameDataBundle, bundle::BundleError::*, validate_bundle};

macro_rules! golden {
    ($name:literal) => {
        include_str!(concat!("../../../tests/golden/bundle/", $name, ".json"))
    };
}

fn parse(s: &str) -> GameDataBundle {
    serde_json::from_str(s).unwrap()
}

#[test]
fn bundle_round_trip() {
    let raw = golden!("valid");
    let b = parse(raw);
    validate_bundle(&b).unwrap();
    assert_eq!(
        serde_json::to_value(&b).unwrap(),
        serde_json::from_str::<Value>(raw).unwrap()
    );
    assert_eq!(parse(&serde_json::to_string(&b).unwrap()), b);
}

#[test]
fn bundle_rejects_missing_reference() {
    assert_eq!(
        validate_bundle(&parse(golden!("missing-reference"))),
        Err(MissingReference("yield item"))
    );
}

#[test]
fn bundle_rejects_unsourced_yield() {
    assert_eq!(
        validate_bundle(&parse(golden!("unsourced-yield"))),
        Err(Invalid("yield source"))
    );
}

#[test]
fn bundle_rejects_newer_schema() {
    assert_eq!(
        validate_bundle(&parse(golden!("newer-schema"))),
        Err(UnsupportedSchema(2))
    );
}

#[test]
fn bundle_rejects_invalid_weights() {
    assert_eq!(
        validate_bundle(&parse(golden!("invalid-weights"))),
        Err(Invalid("tier weights"))
    );
    for weights in [vec![-0.1, 1.1], vec![1.0], vec![f64::NAN, 0.5]] {
        let mut b = parse(golden!("valid"));
        b.echo_tables.substats[0].odds.as_mut().unwrap().weights = weights;
        assert_eq!(validate_bundle(&b), Err(Invalid("tier weights")));
    }
}

#[test]
fn bundle_checks_catalog_and_scenario_links() {
    let mut b = parse(golden!("valid"));
    b.entities.echoes[0].id = b.entities.echoes[1].id;
    assert_eq!(validate_bundle(&b), Err(Duplicate("echo")));
    for (path, field) in [
        ("/entities/echoes/0/sonataIds/0", "echo sonata"),
        (
            "/upgradeCosts/steps/0/materials/0/itemId",
            "upgrade material",
        ),
        ("/upgradeCosts/synthesis/0/inputItemId", "synthesis item"),
        (
            "/convene/standardFiveStars/0/resourceId",
            "standard five star",
        ),
        ("/scenarios/0/hits/0/hitId", "scenario hit"),
        ("/resonatorDefaults/0/requiredSonataId", "default sonata"),
    ] {
        let mut v: Value = serde_json::from_str(golden!("valid")).unwrap();
        *v.pointer_mut(path).unwrap() = json!(999);
        assert_eq!(
            validate_bundle(&serde_json::from_value(v).unwrap()),
            Err(MissingReference(field))
        );
    }
}

#[test]
fn support_score_without_optional_def_or_future_data() {
    let mut v: Value = serde_json::from_str(golden!("valid")).unwrap();
    v["resonatorDefaults"][0]["score"] =
        json!({"kind":"stat_weights","weights":{"energy_regen":0.5}});
    v["combatConstants"]["enemies"][0]
        .as_object_mut()
        .unwrap()
        .remove("enemyBaseDef");
    v["yields"] = json!([]);
    v["convene"]["pools"] = json!([]);
    let b: GameDataBundle = serde_json::from_value(v.clone()).unwrap();
    validate_bundle(&b).unwrap();
    assert_eq!(serde_json::to_value(b).unwrap(), v);
}

#[test]
fn upgrade_node_indices_follow_account_arrays() {
    use wuwakit_schema::bundle::upgrade_costs::UpgradeTarget::*;
    let mut b = parse(golden!("valid"));
    for (last, missing) in [
        (
            MinorNode {
                resonator_id: 1,
                node_index: 7,
            },
            MinorNode {
                resonator_id: 1,
                node_index: 8,
            },
        ),
        (
            InherentSkill {
                resonator_id: 1,
                skill_index: 1,
            },
            InherentSkill {
                resonator_id: 1,
                skill_index: 2,
            },
        ),
    ] {
        b.upgrade_costs.steps[0].target = last;
        validate_bundle(&b).unwrap();
        b.upgrade_costs.steps[0].target = missing;
        assert_eq!(validate_bundle(&b), Err(MissingReference("upgrade node")));
    }
}
