use serde_json::{Value, json};
use wuwakit_schema::{GameDataBundle, bundle::BundleError::*, parse_bundle, validate_bundle};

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
    let b = parse_bundle(raw).unwrap();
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
fn bundle_rejects_unqualified_samples() {
    for (field, value) in [
        ("sampleSize", json!(399)),
        ("patch", json!("")),
        ("patch", json!("2.5-2.1")),
        ("patch", json!("2.1-unknown")),
        ("sol3Phase", json!(0)),
        ("sol3Phase", json!(9)),
    ] {
        let mut data: Value = serde_json::from_str(golden!("valid")).unwrap();
        data["yields"][0][field] = value;
        let bundle = serde_json::from_value(data).unwrap();
        assert_eq!(validate_bundle(&bundle), Err(Invalid("yield sample")));
    }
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
        parse_bundle(golden!("newer-schema")),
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
        ("/scenarios/0/hits/0/hit/hitId", "scenario hit"),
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

#[test]
fn current_schema_rejects_unknown_fields() {
    let current = golden!("newer-schema").replace("Version\": 2", "Version\": 1");
    assert_eq!(parse_bundle(&current), Err(Invalid("bundle JSON")));
}

#[test]
fn rejects_unsafe_hit_ids() {
    for path in [
        "/entities/resonators/0/hits/0/id",
        "/entities/echoes/0/hitsByRarity/5/0/id",
        "/scenarios/0/hits/0/hit/hitId",
    ] {
        let mut v: Value = serde_json::from_str(golden!("valid")).unwrap();
        *v.pointer_mut(path).unwrap() = json!(1_u64 << 53);
        assert_eq!(
            parse_bundle(&v.to_string()),
            Err(Invalid("hit ID")),
            "{path}"
        );
    }
}

#[test]
fn rejects_incomplete_bundle_data() {
    for (path, value, error) in [
        (
            "/entities/echoes/1/entity/slug",
            json!("bird"),
            Duplicate("slug"),
        ),
        (
            "/entities/items/0/entity/names",
            json!({}),
            Invalid("names"),
        ),
        (
            "/entities/echoes/0/phantoms/0/names/en",
            json!(" "),
            Invalid("names"),
        ),
        (
            "/entities/resonators/0/hits/0/levels",
            json!([]),
            Invalid("hit levels"),
        ),
        (
            "/entities/echoes/0/hitsByRarity/5/0/levels",
            json!([]),
            Invalid("hit levels"),
        ),
        (
            "/entities/resonators/0/levels",
            json!([]),
            Invalid("resonator levels"),
        ),
        (
            "/entities/weapons/0/levels",
            json!([]),
            Invalid("weapon levels"),
        ),
        ("/scenarios/0/hits", json!([]), Invalid("scenario hits")),
        (
            "/scenarios/0/hits/1/hit/index",
            json!(2),
            MissingReference("scenario hit"),
        ),
        (
            "/scenarios/0/hits/1/resonatorId",
            json!(99),
            MissingReference("scenario hit"),
        ),
        (
            "/combatConstants/enemies/0/resistancesPct",
            json!({"fusion":10}),
            Invalid("enemy resistances"),
        ),
        (
            "/entities/items/0/entity/slug",
            json!("spark"),
            Duplicate("slug"),
        ),
        ("/entities/items/0/entity/slug", json!(" "), Invalid("slug")),
        (
            "/entities/sonatas/0/pieceThresholds",
            json!([]),
            Invalid("piece threshold"),
        ),
        (
            "/upgradeCosts/expItems/0/expPerItem",
            json!(0),
            Invalid("EXP per item"),
        ),
        (
            "/upgradeCosts/synthesis/0/inputCountPerOutput",
            json!(0),
            Invalid("synthesis input count"),
        ),
        (
            "/yields/0/waveplatesPerRun",
            json!(0),
            Invalid("activity cost"),
        ),
        (
            "/entities/echoes/0/hitsByRarity",
            json!({"9":[]}),
            Invalid("echo hit rarity"),
        ),
        (
            "/echoTables/costs/0/rarityStars",
            json!(9),
            Invalid("echo cost rarity"),
        ),
        (
            "/echoTables/costs/0/expPerLevel",
            json!([100]),
            Invalid("echo EXP"),
        ),
        (
            "/echoTables/costs/0/expPerLevel/3",
            json!(0),
            Invalid("echo EXP"),
        ),
        (
            "/echoTables/costs/0/slotUnlockLevels",
            json!([5, 5]),
            Invalid("slot unlock levels"),
        ),
        (
            "/echoTables/substats/0/rarityStars",
            json!(2),
            Invalid("substat rarity"),
        ),
        (
            "/echoTables/mainStats/0/variable",
            json!([]),
            Invalid("main stat values"),
        ),
        (
            "/echoTables/mainStats/0/fixed/value",
            json!(-1.0),
            Invalid("main stat values"),
        ),
        (
            "/echoTables/mainStats/0/level",
            json!(26),
            Invalid("main stat level"),
        ),
        (
            "/echoTables/substats/0/values/0",
            json!(0.0),
            Invalid("tier values"),
        ),
        (
            "/echoTables/substats/0/key",
            json!("healing_bonus"),
            Invalid("substat key"),
        ),
        (
            "/echoTables/substats/0/key",
            json!("aero_dmg"),
            Invalid("substat key"),
        ),
    ] {
        let mut v: Value = serde_json::from_str(golden!("valid")).unwrap();
        *v.pointer_mut(path).unwrap() = value;
        assert_eq!(parse_bundle(&v.to_string()), Err(error), "{path}");
    }
}

#[test]
fn field_free_variants_reject_extra_fields() {
    for (path, value) in [
        (
            "/resonatorDefaults/0/score",
            json!({"kind":"own_dps","weights":{}}),
        ),
        (
            "/entities/resonators/0/hits/0/kind",
            json!({"kind":"healing","element":"aero"}),
        ),
        (
            "/entities/resonators/0/hits/0/kind",
            json!({"kind":"shield","element":"aero"}),
        ),
        (
            "/entities/items/0/acquisition",
            json!({"kind":"waveplates","reason":"shop"}),
        ),
    ] {
        let mut v: Value = serde_json::from_str(golden!("valid")).unwrap();
        *v.pointer_mut(path).unwrap() = value;
        assert_eq!(
            parse_bundle(&v.to_string()),
            Err(Invalid("bundle JSON")),
            "{path}"
        );
    }
}

#[test]
fn weights_use_final_stats() {
    let mut v: Value = serde_json::from_str(golden!("valid")).unwrap();
    for stat in ["hp", "atk", "def"] {
        for unit in ["pct", "flat"] {
            v["resonatorDefaults"][0]["score"] =
                json!({"kind":"stat_weights","weights":{(format!("{stat}_{unit}")):1}});
            let result = parse_bundle(&v.to_string());
            if unit == "pct" {
                assert_eq!(result, Err(Invalid("final stat weights")));
            } else {
                result.unwrap();
            }
        }
    }
}

#[test]
fn rejects_synthesis_cycles() {
    let mut b = parse(golden!("valid"));
    let recipes = &mut b.upgrade_costs.synthesis;
    let mut reverse = recipes[0].clone();
    reverse.input_item_id = 7;
    reverse.output_item_id = 6;
    recipes.push(reverse);
    assert_eq!(validate_bundle(&b), Err(Invalid("synthesis cycle")));
}

#[test]
fn effect_references_and_limits() {
    let raw: Value = serde_json::from_str(golden!("valid")).unwrap();
    let cases = [
        (
            "/entities/weapons/0/entity/effects/0/id",
            json!("spark-fury"),
            Duplicate("effects.id"),
        ),
        (
            "/entities/resonators/0/entity/effects/1/source/node",
            json!(7),
            Invalid("resonators.effects.source"),
        ),
        (
            "/entities/sonatas/0/entity/effects/0/source/pieces",
            json!(3),
            Invalid("sonatas.effects.source.pieces"),
        ),
        (
            "/entities/echoes/0/entity/effects/0/source",
            json!({"kind":"main_slot","rarity":4}),
            Invalid("bundle JSON"),
        ),
        (
            "/entities/resonators/0/entity/effects/0/effect/scope/hitIds",
            json!([]),
            Invalid("effects.hitIds"),
        ),
        (
            "/entities/resonators/0/entity/effects/5/effect/hitId",
            json!(777),
            MissingReference("effects.damage hit"),
        ),
        (
            "/entities/resonators/0/hits/1/kind",
            json!({"kind":"healing"}),
            MissingReference("effects.damage hit"),
        ),
        (
            "/entities/resonators/0/entity/effects/4/effect/stepPct",
            json!(0),
            Invalid("effects.crit_overflow"),
        ),
        (
            "/entities/resonators/0/entity/effects/5/effect/count",
            json!(0),
            Invalid("effects.extra_hits"),
        ),
        (
            "/entities/resonators/0/entity/effects/6/effect/reason",
            json!(" "),
            Invalid("effects.unsupported"),
        ),
        (
            "/entities/weapons/0/passiveValuesByRank/4",
            json!([]),
            MissingReference("effects.passive.index"),
        ),
        (
            "/entities/weapons/0/passiveValuesByRank/4/0/unit",
            json!("number"),
            Invalid("effects.passive.value or unit"),
        ),
        (
            "/entities/weapons/0/entity/effects/0/activation/defaultStacks",
            json!(3),
            Invalid("effects.activation.defaultStacks"),
        ),
        (
            "/scenarios/0/hits/0/activeBuffs/0/effectId",
            json!("missing"),
            MissingReference("activeBuffs.effectId"),
        ),
        (
            "/scenarios/0/hits/0/activeBuffs/0/providerResonatorId",
            json!(5),
            MissingReference("activeBuffs.providerResonatorId"),
        ),
        (
            "/scenarios/0/hits/0/activeBuffs/0/stacks",
            json!(3),
            Invalid("activeBuffs.stacks"),
        ),
        (
            "/scenarios/0/hits/0/activeBuffs/1/effectId",
            json!("wind-boost"),
            Duplicate("activeBuffs.effectId and providerResonatorId"),
        ),
    ];
    for (path, value, error) in cases {
        let mut v = raw.clone();
        *v.pointer_mut(path).unwrap() = value;
        assert_eq!(parse_bundle(&v.to_string()), Err(error), "{path}");
    }
}

#[test]
fn rejects_invalid_trigger_and_stack_rules() {
    let raw: Value = serde_json::from_str(golden!("valid")).unwrap();
    let limits = json!([{"node":1,"maxStacks":3}]);
    for (path, field, value, error) in [
        (
            "resonators/0/entity/effects/5",
            "activation",
            json!({"kind":"always"}),
            Invalid("effects.activation.always"),
        ),
        (
            "resonators/0/entity/effects/5/activation",
            "defaultStacks",
            json!(1),
            Invalid("effects.activation.defaultStacks"),
        ),
        (
            "resonators/0/entity/effects/1",
            "maxStacks",
            json!(2),
            Invalid("effects.activation.always"),
        ),
        (
            "resonators/0/entity/effects/1",
            "maxStacksByNode",
            limits.clone(),
            Invalid("effects.activation.always"),
        ),
        (
            "resonators/0/entity/effects/2/activation",
            "defaultStacks",
            json!(1),
            Invalid("effects.activation.defaultStacks"),
        ),
        (
            "weapons/0/entity/effects/0",
            "target",
            json!("active"),
            Invalid("effects.activation.defaultStacks"),
        ),
        (
            "weapons/0/entity/effects/0",
            "maxStacksByNode",
            limits,
            Invalid("effects.maxStacksByNode"),
        ),
        (
            "resonators/0/entity/effects/3",
            "target",
            json!("team"),
            Invalid("effects.hitIds"),
        ),
        (
            "echoes/1/entity/effects/0/effect",
            "hitId",
            json!(20000101),
            MissingReference("effects.damage hit"),
        ),
    ] {
        let mut v = raw.clone();
        v["entities"].pointer_mut(&format!("/{path}")).unwrap()[field] = value;
        assert_eq!(parse_bundle(&v.to_string()), Err(error), "{path}/{field}");
    }
    for (index, field, value) in [
        (0, "node", 0),
        (1, "node", 7),
        (1, "node", 1),
        (0, "maxStacks", 1),
        (1, "maxStacks", 2),
    ] {
        let mut v = raw.clone();
        v["entities"]["resonators"][2]["entity"]["effects"][0]["maxStacksByNode"][index][field] =
            json!(value);
        assert_eq!(
            parse_bundle(&v.to_string()),
            Err(Invalid("effects.maxStacksByNode"))
        );
    }
}

#[test]
fn rejects_invalid_buff_providers_and_stacks() {
    let raw: Value = serde_json::from_str(golden!("valid")).unwrap();
    for (index, field, value, reason) in [
        (
            2,
            "providerWeaponRank",
            Value::Null,
            "activeBuffs.providerWeaponRank",
        ),
        (
            2,
            "providerWeaponRank",
            json!(0),
            "activeBuffs.providerWeaponRank",
        ),
        (
            2,
            "providerWeaponRank",
            json!(6),
            "activeBuffs.providerWeaponRank",
        ),
        (
            0,
            "providerWeaponRank",
            json!(1),
            "activeBuffs.providerWeaponRank",
        ),
        (
            2,
            "providerResonatorId",
            json!(1306),
            "activeBuffs.incoming",
        ),
        (1, "stacks", json!(5), "activeBuffs.stacks"),
        (
            1,
            "withoutInherentSkill",
            json!({"node": 3, "stacks": 0}),
            "activeBuffs.withoutInherentSkill",
        ),
        (
            1,
            "withoutInherentSkill",
            json!({"node": 1, "stacks": 4}),
            "activeBuffs.withoutInherentSkill",
        ),
    ] {
        let mut v = raw.clone();
        v["scenarios"][1]["hits"][0]["activeBuffs"][index][field] = value;
        assert_eq!(
            parse_bundle(&v.to_string()),
            Err(Invalid(reason)),
            "{field}"
        );
    }
    let mut v = raw;
    v["entities"]["resonators"][1]["weaponType"] = json!("sword");
    assert_eq!(
        parse_bundle(&v.to_string()),
        Err(Invalid("activeBuffs.weaponType"))
    );
}

#[test]
fn self_buff_on_a_teammates_hit_needs_the_providers_extra_hit() {
    let mut v: Value = serde_json::from_str(golden!("valid")).unwrap();
    let marcato = json!({"effectId":"marcato","providerResonatorId":1204,"stacks":1});
    let mut inactive = marcato.clone();
    inactive["stacks"] = json!(0);
    let own = json!({"effectId":"own","providerResonatorId":1204,"stacks":1});
    let resonators = v["entities"]["resonators"].as_array_mut().unwrap();
    let find = |id: u32, effect: &str| {
        let owner = resonators.iter().find(|r| r["id"] == id).unwrap();
        let mut effects = owner["entity"]["effects"].as_array().unwrap().iter();
        effects.find(|e| e["id"] == effect).unwrap().clone()
    };
    // The same extra hit, but only its owner can trigger it, plus a self buff.
    let mut own_hit = find(1204, "marcato");
    own_hit["id"] = json!("own");
    own_hit["target"] = json!("self");
    let mut self_buff = find(1306, "crown");
    self_buff["id"] = json!("crit");
    let mortefi = resonators.iter_mut().find(|r| r["id"] == 1204).unwrap();
    let effects = mortefi["entity"]["effects"].as_array_mut().unwrap();
    effects.extend([own_hit, self_buff]);
    let crit = json!({"effectId":"crit","providerResonatorId":1204,"stacks":1});
    for (buffs, ok) in [
        (vec![&crit], false),
        (vec![&crit, &inactive], false),
        (vec![&own], false),
        (vec![&crit, &own], false),
        (vec![&crit, &marcato], true),
    ] {
        v["scenarios"][1]["hits"][0]["activeBuffs"] = json!(buffs);
        let error = parse_bundle(&v.to_string()).err();
        assert_eq!(
            error,
            (!ok).then_some(Invalid("activeBuffs.self")),
            "{buffs:?}"
        );
    }
}

#[test]
fn echo_effect_hits_must_exist_at_every_rarity() {
    let mut v: Value = serde_json::from_str(golden!("valid")).unwrap();
    let rarities = &mut v["entities"]["echoes"][1]["hitsByRarity"];
    rarities["4"] = rarities["5"].clone();
    parse_bundle(&v.to_string()).unwrap();
    for rarity in ["4", "5"] {
        let mut v = v.clone();
        v["entities"]["echoes"][1]["hitsByRarity"][rarity][1]["id"] = json!(1);
        assert!(parse_bundle(&v.to_string()).is_err(), "{rarity}");
    }
}

#[test]
fn effects_reject_unknown_fields() {
    let mut v: Value = serde_json::from_str(golden!("valid")).unwrap();
    for path in [
        "/entities/resonators/0/entity/effects/2/source",
        "/entities/resonators/0/entity/effects/1/activation",
        "/entities/resonators/0/entity/effects/5/effect",
        "/scenarios/0/hits/0/activeBuffs/0",
    ] {
        v.pointer_mut(path).unwrap()["unknown"] = json!(1);
        assert_eq!(
            parse_bundle(&v.to_string()),
            Err(Invalid("bundle JSON")),
            "{path}"
        );
        v.pointer_mut(path)
            .unwrap()
            .as_object_mut()
            .unwrap()
            .remove("unknown");
    }
}

#[test]
fn kit_source_is_resonator_only() {
    let mut raw: Value = serde_json::from_str(golden!("valid")).unwrap();
    raw["entities"]["resonators"][0]["entity"]["effects"][0]["source"] = json!({"kind": "kit"});
    parse_bundle(&raw.to_string()).unwrap();
    raw["entities"]["weapons"][0]["entity"]["effects"][0]["source"] = json!({"kind": "kit"});
    assert_eq!(
        parse_bundle(&raw.to_string()),
        Err(Invalid("weapons.effects.source"))
    );
}
