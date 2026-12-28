use serde_json::{Value, json};
use uuid::Uuid;
use wuwakit_schema::{
    GameDataBundle, StatKey, StatRoll,
    ValidationCode::*,
    WosDocument,
    convert::wuthering_tools::{export, import},
    import::{ImportSource, plan_import},
    parse_bundle,
};

const SAMPLE: &str = include_str!("interchange/tools.json");
const CHANGED: &str = include_str!("interchange/tools-changed.json");

fn bundle() -> GameDataBundle {
    let mut b = parse_bundle(include_str!("../../../tests/golden/bundle/valid.json")).unwrap();
    let e = &mut b.entities;
    for (row, name) in [
        (&mut e.echoes[0].entity, "Hoartoise"),
        (&mut e.sonatas[0].entity, "Freezing Frost"),
        (&mut e.weapons[0].entity, "Emerald of Genesis"),
        (&mut e.resonators[0].entity, "Aemeath"),
    ] {
        row.names.insert("en".into(), name.into());
    }
    e.resonators[1]
        .entity
        .names
        .insert("en".into(), "Anna".into());
    for (key, values) in [
        (StatKey::AtkFlat, vec![30.]),
        (StatKey::AtkPct, vec![6.4, 7.1]),
    ] {
        let mut row = b.echo_tables.substats[0].clone();
        row.key = key;
        row.values = values;
        row.odds = None;
        b.echo_tables.substats.push(row);
    }
    b
}
fn ids() -> impl FnMut() -> Uuid {
    let mut next = 0;
    move || {
        next += 1;
        Uuid::from_u128(next)
    }
}
fn read(json: &str, b: &GameDataBundle) -> (WosDocument, Vec<String>) {
    let source = import(json, b, ids()).unwrap();
    let ImportSource::Observations {
        records,
        unsupported_fields,
    } = source
    else {
        panic!("expected observations")
    };
    (records, unsupported_fields)
}
fn edit(section: &str, change: impl FnOnce(&mut Value)) -> String {
    let mut file: Value = serde_json::from_str(SAMPLE).unwrap();
    let mut inner: Value = serde_json::from_str(file["data"][section].as_str().unwrap()).unwrap();
    change(&mut inner);
    file["data"][section] = json!(inner.to_string());
    file.to_string()
}

#[test]
fn samples_survive_review_with_distinct_copies_and_unknown_progression() {
    let b = bundle();
    let empty = WosDocument {
        schema_version: 1,
        patch: b.patch.clone(),
        echoes: vec![],
        weapons: vec![],
        resonators: vec![],
    };
    for (sample, percent) in [(SAMPLE, 6.4), (CHANGED, 7.1)] {
        let plan = plan_import(import(sample, &b, ids()).unwrap(), &empty, &b);
        let doc = plan.apply(&empty, &[], &b).unwrap();
        assert_eq!(doc.echoes.len(), 2);
        let (a, z) = (&doc.echoes[0], &doc.echoes[1]);
        assert_ne!(a.instance_id, z.instance_id);
        assert_eq!(
            (a.echo_id, a.sonata_id, a.cost, a.rarity),
            (3, Some(5), Some(1), Some(5))
        );
        assert_eq!(
            (a.equipped_by, a.equipped_slot, z.equipped_by),
            (Some(Some(1)), Some(1), Some(None))
        );
        assert_eq!(a.substats, z.substats);
        assert_eq!(
            a.substats,
            Some(vec![
                StatRoll {
                    key: StatKey::AtkFlat,
                    value: 30.
                },
                StatRoll {
                    key: StatKey::AtkPct,
                    value: percent
                }
            ])
        );
        assert_eq!((a.main_stat, a.level, z.locked), (None, None, None));
        assert_eq!(
            (
                doc.weapons[0].weapon_id,
                doc.weapons[0].equipped_by,
                doc.weapons[0].rank
            ),
            (2, Some(Some(1)), None)
        );
        assert_eq!(doc.resonators[0].level, None);
        for field in [".stat = ATK", ".builds", ".teamRotations", ".locked"] {
            assert!(plan.unsupported_fields.iter().any(|f| f.contains(field)));
        }
    }
}

#[test]
fn round_trip_preserves_every_representable_field() {
    let b = bundle();
    let (mut doc, _) = read(CHANGED, &b);
    let expected = doc.clone();
    for e in &mut doc.echoes {
        e.main_stat = Some(StatRoll {
            key: StatKey::AtkPct,
            value: 18.,
        });
        e.locked = Some(true);
    }
    doc.weapons[0].rank = Some(2);
    let result = export(&doc, &b).unwrap();
    assert!(result.warnings[0].contains("entire"));
    for field in [
        "echoes[1].mainStat.value",
        "echoes[0].locked",
        "weapons[0].rank",
    ] {
        assert!(result.unsupported_fields.contains(&field.to_owned()));
    }
    assert_eq!(read(&result.json, &b).0, expected);
}

#[test]
fn bad_records_never_produce_a_partial_source() {
    let b = bundle();
    for file in [
        SAMPLE[..SAMPLE.len() - 1].to_owned(),
        edit("inventory", |i| {
            i["echoes"][1]["echoSubStatsValue2"] = json!(9.9)
        }),
        edit("inventory", |i| {
            i["echoes"][1]["echoId"] = i["echoes"][0]["echoId"].clone()
        }),
        edit("inventory", |i| {
            i["echoes"][0]["echo"] = json!("Missing");
            i["echoes"][0]["echoSubStatsType1"] = json!("Bad");
        }),
        edit("inventory", |i| {
            i["echoes"][0]["echoSet"] = json!("Missing");
            i["echoes"][0]["echoSubStatsValue2"] = json!(9.9);
        }),
        edit("inventory", |i| {
            i["echoes"][0]["echo"] = json!("Missing");
            i["echoes"][1]["echoId"] = i["echoes"][0]["echoId"].clone();
        }),
        edit("inventory", |i| i["equipped"]["null"]["Aemeath"] = json!(5)),
    ] {
        assert!(!import(&file, &b, ids()).unwrap_err()[0].path.is_empty());
    }
}

#[test]
fn leftovers_of_normal_app_use_do_not_reject_the_file() {
    let b = bundle();
    let (expected, _) = read(SAMPLE, &b);
    let file = edit("inventory", |i| {
        i["equipped"]["null"]["Aemeath"] = json!(0);
        i["equipped"]["removed"] = json!({});
        i["equipped"]["deleted"] = json!({"Aemeath":0});
        let worn = i["echoes"][0]["echoId"].as_str().unwrap().to_owned();
        i["equipped"][worn]["Deleted"] = json!(2);
        for echo in [0, 1] {
            i["echoes"][echo]["echoSubStatsType5"] = json!("none");
            i["echoes"][echo]["echoSubStatsValue5"] = json!(0);
        }
        i["echoes"][1]["stat"] = json!("none");
        i["echoes"][1]["rank"] = json!("5");
        i["echoes"][1]["type"] = json!("1");
        let mut blank = i["echoes"][1].clone();
        blank["echoId"] = json!("blank");
        blank["echo"] = Value::Null;
        i["echoes"].as_array_mut().unwrap().push(blank);
    });
    let (doc, report) = read(&file, &b);
    assert_eq!(doc.echoes, expected.echoes);
    for text in [
        "echoes[2].echo (unfinished",
        "echoes[1].stat (not chosen)",
        "equipped.null.Aemeath (outdated",
        "equipped.deleted (deleted Echo)",
        "Deleted (deleted character)",
    ] {
        assert!(report.iter().any(|s| s.contains(text)), "{text}");
    }
    let file = edit("inventory", |i| {
        i["echoes"][1]["echoSubStatsValue2"] = json!(0)
    });
    assert_eq!(read(&file, &b).0.echoes[1].substats, None);
    let file = edit("character", |c| {
        c["characters"]["Aemeath"]["echoes"]["1"]["echoId"] = json!("deleted")
    });
    assert_eq!(read(&file, &b).0, expected);
}

#[test]
fn incomplete_substats_still_validate_populated_rolls() {
    let file = edit("inventory", |i| {
        i["echoes"][0]["echoSubStatsType1"] = json!("HealingBonus");
        i["echoes"][0]["echoSubStatsValue1"] = json!(10);
        i["echoes"][0]["echoSubStatsValue2"] = json!(0);
    });
    let errors = import(&file, &bundle(), ids()).unwrap_err();
    assert_eq!(errors[0].code, MainOnlyStat);
}

#[test]
fn skipped_inventory_rows_keep_references_and_leave_spares_unknown() {
    for field in ["echo", "echoSet"] {
        let file = edit("inventory", |i| i["echoes"][0][field] = json!("Missing"));
        let (doc, report) = read(&file, &bundle());
        assert_eq!(doc.echoes.len(), 1);
        assert_eq!(doc.echoes[0].equipped_by, None);
        assert_eq!(doc.weapons.len(), 1);
        assert!(report.iter().any(|s| s.contains(&format!(
            "data.inventory.echoes[0].{field} = Missing (unknown"
        ))));
    }
}

#[test]
fn skipped_character_claims_do_not_confirm_unequipped() {
    let (doc, report) = read(&SAMPLE.replace("Aemeath", "RoverAeroFemale"), &bundle());
    assert!(doc.resonators.is_empty() && doc.weapons.is_empty());
    assert_eq!(doc.echoes.len(), 2);
    assert!(
        doc.echoes
            .iter()
            .all(|e| e.equipped_by.is_none() && e.equipped_slot.is_none())
    );
    assert!(
        report
            .iter()
            .any(|s| s.contains("characters.RoverAeroFemale = RoverAeroFemale (unknown"))
    );
}

#[test]
fn unknown_weapon_keeps_the_character_and_echoes() {
    let file = edit("character", |c| {
        c["characters"]["Aemeath"]["weapon"] = json!("Missing")
    });
    let (doc, report) = read(&file, &bundle());
    assert!(doc.weapons.is_empty());
    assert_eq!(doc.resonators.len(), 1);
    assert_eq!(doc.echoes[0].equipped_by, Some(Some(1)));
    assert!(
        report
            .iter()
            .any(|s| s.contains("Aemeath.weapon = Missing (unknown"))
    );
}

#[test]
fn skin_import_exports_base_key_and_weapon_alias_round_trips() {
    let mut b = bundle();
    b.entities.weapons[0]
        .entity
        .names
        .insert("en".into(), "Sword#18".into());
    let file = SAMPLE
        .replace("Hoartoise", "PhantomHoartoise")
        .replace("EmeraldOfGenesis", "Sword18");
    let (mut doc, _) = read(&file, &b);
    assert_eq!(doc.weapons[0].weapon_id, 2);
    assert_eq!(doc.echoes[0].echo_id, 3);
    doc.echoes[0].main_stat = Some(StatRoll {
        key: StatKey::AtkPct,
        value: 18.,
    });
    let out = export(&doc, &b).unwrap().json;
    assert!(out.contains("Hoartoise") && !out.contains("Phantom"));
    assert!(out.contains("Sword18"));
}

#[test]
fn inline_slot_leaves_unclaimed_equipment_unknown() {
    let file = edit("character", |c| {
        c["characters"]["Aemeath"]["echoes"]["4"] = json!({"type":1,"rank":5,"stat":"ATK"});
    });
    let (doc, report) = read(&file, &bundle());
    assert_eq!(doc.echoes[0].equipped_slot, Some(1));
    assert_eq!(doc.echoes[1].equipped_by, None);
    assert!(
        report
            .iter()
            .any(|s| s.contains("Aemeath.echoes.4 (inline"))
    );
}

#[test]
fn slot_zero_wins_over_stale_main_echo() {
    let file = edit("character", |c| {
        c["characters"]["Aemeath"]["mainEcho"]["rank"] = json!(4)
    });
    let (doc, report) = read(&file, &bundle());
    assert_eq!(doc.echoes[0].rarity, Some(5));
    assert_eq!(doc.echoes[0].equipped_slot, Some(1));
    assert!(
        report
            .iter()
            .any(|s| s.contains("Aemeath.mainEcho disagrees"))
    );
}

#[test]
fn empty_main_slot_round_trips_without_disagreement() {
    let b = bundle();
    let (mut doc, _) = read(SAMPLE, &b);
    doc.echoes.clear();
    let backup = export(&doc, &b).unwrap();
    let (reimported, report) = read(&backup.json, &b);
    assert_eq!(reimported.resonators.len(), 1);
    assert!(
        !report.iter().any(|s| s.contains("mainEcho disagrees")),
        "{report:?}"
    );
}

#[test]
fn unsupported_version_precedes_record_decoding_and_each_json_is_bounded() {
    let b = bundle();
    let bad = r#"{"meta":{"version":"12"},"data":{"inventory":"["}}"#;
    assert_eq!(
        import(bad, &b, ids()).unwrap_err()[0].code,
        UnsupportedSchemaVersion
    );
    let deep = format!("{}0{}", "[".repeat(40), "]".repeat(40));
    let mut file: Value = serde_json::from_str(SAMPLE).unwrap();
    file["data"]["inventory"] = json!(deep);
    for input in [
        deep,
        file.to_string(),
        " ".repeat(8 * 1024 * 1024 + 1),
        r#"{"a":1,"a":2}"#.into(),
    ] {
        assert_eq!(import(&input, &b, ids()).unwrap_err()[0].code, InvalidJson);
    }
}

#[test]
fn multiple_claims_and_partial_views_do_not_guess_an_owner() {
    let b = bundle();
    let file = edit("character", |c| {
        c["characters"]["Anna"] = json!({"echoes":{"0":{"echoId":"71u5jpqlf7"}}})
    });
    let (doc, report) = read(&file, &b);
    assert_eq!(doc.echoes.len(), 2);
    assert!(
        doc.echoes
            .iter()
            .all(|e| e.equipped_by.is_none() && e.equipped_slot.is_none())
    );
    assert!(
        report
            .iter()
            .any(|s| s.contains("Aemeath") && s.contains("Anna"))
    );
    let file = edit("inventory", |i| {
        i.as_object_mut().unwrap().remove("equipped");
    });
    assert!(
        read(&file, &b)
            .0
            .echoes
            .iter()
            .all(|e| e.equipped_by.is_none())
    );
}

#[test]
fn export_reports_incomplete_cards_and_rejects_ambiguous_names() {
    let mut b = bundle();
    let (doc, _) = read(SAMPLE, &b);
    let backup = export(&doc, &b).unwrap();
    assert!(
        backup
            .unsupported_fields
            .iter()
            .any(|s| s.starts_with("echoes[1]"))
    );
    assert!(backup.unsupported_fields.iter().any(|s| s == "patch"));
    assert!(read(&backup.json, &b).0.echoes.is_empty());
    b.entities.resonators[1]
        .entity
        .names
        .insert("en".into(), "aemeath".into());
    assert_eq!(export(&doc, &b).unwrap_err()[0].code, UnknownPatchId);
}

#[test]
fn rover_bodies_keep_their_own_id() {
    let mut b = bundle();
    for id in [1406, 1408] {
        let mut row = b.entities.resonators[0].clone();
        row.id = id;
        row.entity.names.insert("en".into(), "Rover: Aero".into());
        b.entities.resonators.push(row);
    }
    let (mut doc, _) = read(&SAMPLE.replace("Aemeath", "RoverAeroFemale"), &b);
    assert_eq!(doc.resonators[0].resonator_id, 1408);
    assert_eq!(doc.echoes[0].equipped_by, Some(Some(1408)));
    doc.echoes.clear();
    assert!(export(&doc, &b).unwrap().json.contains("RoverAeroFemale"));
}
