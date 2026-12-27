use serde_json::{Value, json};
use uuid::Uuid;
use wuwakit_schema::{
    GameDataBundle, StatKey, StatRoll,
    ValidationCode::*,
    WosDocument,
    bundle::entities::Forte,
    convert::tacet_lab::{export, import},
    import::{ImportSource, plan_import},
    parse_bundle,
};

const SAMPLE: &str = include_str!("interchange/tacet-r2.json");

const DATE: &str = "2026-12-27T16:54:34.276Z";
const MS: u64 = 1_798_390_474_276;

fn fresh() -> impl FnMut() -> Uuid {
    let mut next = 0;
    move || {
        next += 1;
        Uuid::from_u128(next)
    }
}

// Give each item its backup ID again, so exports compare with the committed files.
fn ids(file: &str) -> impl FnMut() -> Uuid {
    let f: Value = serde_json::from_str(file).unwrap();
    let ids: Vec<Uuid> = ["echoes", "weapons"]
        .iter()
        .flat_map(|k| f[k].as_array().unwrap())
        .map(|row| serde_json::from_value(row["id"].clone()).unwrap())
        .collect();
    let mut ids = ids.into_iter();
    move || ids.next().unwrap()
}

fn read(file: &str, b: &GameDataBundle) -> (WosDocument, Vec<String>) {
    let ImportSource::Observations {
        records,
        unsupported_fields,
    } = import(file, b, ids(file)).unwrap()
    else {
        panic!("expected observations")
    };
    (records, unsupported_fields)
}

fn bundle() -> GameDataBundle {
    let mut b = parse_bundle(include_str!("../../../tests/golden/bundle/valid.json")).unwrap();
    b.patch = "4.0".into();
    let e = &mut b.entities;
    e.resonators[0].id = 1210;
    let hit = e.resonators[0].hits[0].clone();
    for r in &mut e.resonators[..2] {
        r.hits = [
            Forte::Normal,
            Forte::Skill,
            Forte::Circuit,
            Forte::Liberation,
            Forte::Intro,
        ]
        .into_iter()
        .map(|key| {
            let mut h = hit.clone();
            h.forte = Some(key);
            h.levels.resize(10, h.levels[0].clone());
            h
        })
        .collect();
    }
    e.weapons[0].id = 21020015;
    e.echoes[0].id = 390070105;
    e.echoes[0].sonata_ids = vec![5, 1];
    e.sonatas[0].id = 1;
    for (row, name) in [
        (&mut e.resonators[0].entity, "Aemeath"),
        (&mut e.weapons[0].entity, "Emerald of Genesis"),
        (&mut e.echoes[0].entity, "Hoartoise"),
        (&mut e.sonatas[0].entity, "Freezing Frost"),
    ] {
        row.names.insert("en".into(), name.into());
    }
    let tables = &mut b.echo_tables;
    tables.main_stats[0].level = 25;
    tables.main_stats[0].variable[0].value = 18.;
    for (key, values) in [
        (StatKey::AtkFlat, vec![30.]),
        (StatKey::AtkPct, vec![6.4, 7.1]),
        (StatKey::DefPct, vec![8.1]),
    ] {
        let mut row = tables.substats[0].clone();
        row.key = key;
        row.values = values;
        row.odds = None;
        tables.substats.push(row);
    }
    b
}

fn sample() -> Value {
    serde_json::from_str(SAMPLE).unwrap()
}

#[test]
fn backups_preserve_copies_owners_and_progression() {
    let b = bundle();
    for (file, rank) in [
        (include_str!("interchange/tacet.json"), None),
        (include_str!("interchange/tacet-changed.json"), None),
        (include_str!("interchange/tacet-equipped.json"), Some(1)),
        (SAMPLE, Some(2)),
    ] {
        let (doc, loss) = read(file, &b);
        assert_eq!(doc.echoes.len(), 2);
        let (a, z) = (&doc.echoes[0], &doc.echoes[1]);
        assert_ne!(a.instance_id, z.instance_id);
        assert_eq!(
            (a.echo_id, a.sonata_id, a.level),
            (390070105, Some(1), Some(25))
        );
        assert_eq!(
            (a.equipped_by, a.equipped_slot, z.equipped_by),
            (Some(Some(1210)), None, Some(None))
        );
        assert_eq!((a.locked, a.discarded), (Some(false), None));
        assert_eq!(a.main_stat.unwrap().value, 18.);
        assert_eq!(a.substats, z.substats);
        let stats = a.substats.as_ref().unwrap();
        assert_eq!((stats[0].key, stats[0].value), (StatKey::AtkFlat, 30.));
        assert_eq!((stats[1].key, stats[1].value), (StatKey::AtkPct, 6.4));
        assert_eq!(doc.weapons.first().and_then(|w| w.rank), rank);
        if let Some(w) = doc.weapons.first() {
            assert_eq!(
                (w.weapon_id, w.equipped_by, w.ascension),
                (21020015, Some(Some(1210)), None)
            );
        }
        let r = &doc.resonators[0];
        assert_eq!(
            (
                r.level,
                r.resonance_chain,
                r.forte.as_ref().and_then(|f| f.normal)
            ),
            (Some(1), Some(0), Some(1))
        );
        for key in [
            "$.teams",
            "$.builds",
            "$.theorycraftBuilds",
            "$.settings",
            "echoes[0].excluded",
        ] {
            assert!(loss.iter().any(|s| s == key), "{key}");
        }
        let out = export(&doc, &b, DATE, MS, || {
            Uuid::from_u128(0xa6c83c46_9e13_48d5_a05c_e7364aa38e31)
        })
        .unwrap();
        assert_eq!(read(&out.json, &b).0, doc);
        if rank == Some(2) {
            assert_eq!(
                serde_json::from_str::<Value>(&out.json).unwrap(),
                serde_json::from_str::<Value>(include_str!("interchange/tacet-export.json"))
                    .unwrap()
            );
        }
    }
}

#[test]
fn unknowns_are_individual_losses_and_skipped_ids_still_resolve() {
    let b = bundle();
    let mut f = sample();
    f["echoes"][0]["name"] = json!("Phantom: Hoartoise");
    f["echoes"][0]["sonata"] = json!("Unknown set");
    f["echoes"][0]["subStats"][1]["key"] = json!("futureStat");
    f["echoes"][1]["extra"] = json!(true);
    f["weapons"][0]["catalogId"] = json!("123");
    f["characters"][0]["catalogId"] = json!("123");
    f["teams"] = json!([{"id":"test"}]);
    let (doc, loss) = read(&f.to_string(), &b);
    assert_eq!(doc.echoes.len(), 1);
    assert_eq!(doc.echoes[0].equipped_by, None);
    assert!(doc.weapons.is_empty() && doc.resonators.is_empty());
    for path in [
        "echoes[0].name",
        "echoes[0].sonata",
        "echoes[0].subStats[1].key",
        "echoes[1].extra",
        "weapons[0].catalogId",
        "characters[0].catalogId",
        "$.teams",
    ] {
        assert!(loss.iter().any(|s| s.starts_with(path)), "{path}");
    }
    f["echoes"][1]["id"] = f["echoes"][0]["id"].clone();
    assert_eq!(
        import(&f.to_string(), &b, fresh()).unwrap_err()[0].code,
        DuplicateInstanceId
    );
}

#[test]
fn conflicting_claims_are_ambiguous_even_with_identical_character_names() {
    let mut b = bundle();
    b.entities.resonators[1]
        .entity
        .names
        .insert("en".into(), "Aemeath".into());
    let mut f = sample();
    let mut other = f["characters"][0].clone();
    other["id"] = json!(Uuid::from_u128(1));
    other["catalogId"] = json!("1204");
    f["characters"].as_array_mut().unwrap().push(other);
    let mut claim = f["equippedLoadouts"][0].clone();
    claim["characterId"] = json!(Uuid::from_u128(1));
    claim["weaponId"] = json!("");
    f["equippedLoadouts"].as_array_mut().unwrap().push(claim);
    let (doc, loss) = read(&f.to_string(), &b);
    assert_eq!(doc.echoes[0].equipped_by, None);
    assert!(loss.iter().any(|s| s.contains("ambiguous ownership")));
    assert_eq!(doc.weapons[0].equipped_by, Some(Some(1210)));
}

#[test]
fn rounds_display_units_and_reports_unrepresentable_fields() {
    let mut b = bundle();
    // The game shows 4.176 as 4.1.
    let mut level = b.echo_tables.main_stats[0].clone();
    level.level = 1;
    level.variable[0].value = 4.176;
    b.echo_tables.main_stats.push(level);
    let mut f = sample();
    f["echoes"][1]["subStats"] =
        json!([{"key":"atk","value":29.999},{"key":"defPercent","value":8.09999}]);
    let (mut doc, _) = read(&f.to_string(), &b);
    let rolls = doc.echoes[1].substats.as_ref().unwrap();
    assert_eq!((rolls[0].value, rolls[1].value), (30., 8.1));
    doc.resonators[0].forte.as_mut().unwrap().intro = None;
    doc.echoes[0].discarded = Some(false);
    doc.echoes[0].equipped_slot = Some(3);
    doc.echoes[1].equipped_by = None;
    let out = export(&doc, &b, DATE, MS, || Uuid::from_u128(1)).unwrap();
    for path in [
        "resonators[0].forte",
        "echoes[0].discarded",
        "echoes[0].equippedSlot",
        "echoes[1]",
    ] {
        assert!(out.unsupported_fields.iter().any(|s| s.starts_with(path)));
    }
    let (again, _) = read(&out.json, &b);
    assert_eq!(again.echoes.len(), 1);
    assert_eq!(again.resonators[0].forte, None);
    f["echoes"][1]["level"] = json!(1);
    f["echoes"][1]["subStats"] = json!([]);
    f["echoes"][1]["mainStat"]["value"] = json!(4.176);
    let (doc, _) = read(&f.to_string(), &b);
    assert_eq!(doc.echoes[1].main_stat.unwrap().value, 4.1);
}

#[test]
fn invalid_files_produce_no_observations() {
    let b = bundle();
    assert_eq!(
        import(&SAMPLE[..500], &b, fresh()).unwrap_err()[0].code,
        InvalidJson
    );
    for (path, value, code) in [
        ("/schemaVersion", json!(6), UnsupportedSchemaVersion),
        (
            "/gameDataVersion",
            json!("catalog-5.0"),
            UnsupportedSchemaVersion,
        ),
        ("/echoes/1/subStats/1/value", json!(0.064), InvalidStatValue),
        ("/characters/0/skillLevels", json!([1, 2]), InvalidField),
        ("/characters/0/skillLevels/1", json!(11), InvalidLevel),
        ("/echoes/1/mainStat/value", json!(17.), InvalidStatValue),
        ("/echoes/1/level", Value::Null, InvalidField),
        ("/weapons/0/rank", json!(0), InvalidRank),
        (
            "/equippedLoadouts/0/echoIds/0",
            json!(Uuid::from_u128(1)),
            InvalidInstanceId,
        ),
    ] {
        let mut f = sample();
        *f.pointer_mut(path).unwrap() = value;
        let errors = import(&f.to_string(), &b, fresh()).unwrap_err();
        assert!(errors.iter().any(|e| e.code == code), "{path}: {errors:?}");
    }
}

#[test]
fn rejects_broken_sections_and_reports_conflicting_labels() {
    let b = bundle();
    let mut f = sample();
    f["teams"] = json!({});
    assert_eq!(
        import(&f.to_string(), &b, fresh()).unwrap_err()[0].path,
        "teams"
    );
    f["teams"] = json!([]);
    f["echoes"][0]["equippedByName"] = json!("Unknown");
    let (doc, loss) = read(&f.to_string(), &b);
    assert_eq!(doc.echoes[0].equipped_by, None);
    assert!(loss.iter().any(|s| s.contains("equippedByName = Unknown")));
}

#[test]
fn manual_stats_and_rover_survive_round_trip() {
    use StatKey::*;
    let mut b = bundle();
    let e = &mut b.entities;
    e.resonators[0].id = 1501;
    e.resonators[0]
        .entity
        .names
        .insert("en".into(), "Rover: Spectro".into());
    for (id, name, cost, set, label) in [
        (6000077, "Abyssal Gladius", 3, 12, "Midnight Veil"),
        (6000042, "Crownless", 4, 6, "Havoc Eclipse"),
    ] {
        let mut echo = e.echoes[0].clone();
        echo.id = id;
        echo.entity.names.insert("en".into(), name.into());
        echo.cost = cost;
        echo.sonata_ids = vec![set];
        e.echoes.push(echo);
        let mut sonata = e.sonatas[0].clone();
        sonata.id = set;
        sonata.entity.names.insert("en".into(), label.into());
        e.sonatas.push(sonata);
    }
    // Expected rolls in download order, in display units.
    let mains = [
        (3, EnergyRegen, 32.),
        (3, FusionDmg, 30.),
        (4, HealingBonus, 26.4),
        (1, DefPct, 18.),
        (3, HavocDmg, 30.),
        (4, CritRate, 22.),
        (3, AeroDmg, 30.),
        (3, SpectroDmg, 30.),
        (1, HpPct, 22.8),
        (3, ElectroDmg, 30.),
        (3, GlacioDmg, 30.),
        (4, CritDmg, 44.),
        (1, AtkPct, 18.),
    ];
    let subs = [
        (LiberationDmg, 6.4),
        (CritRate, 6.3),
        (CritDmg, 12.6),
        (HpFlat, 320.),
        (AtkFlat, 30.),
        (DefFlat, 40.),
        (HpPct, 6.4),
        (AtkPct, 6.4),
        (DefPct, 8.1),
        (EnergyRegen, 6.8),
        (BasicDmg, 6.4),
        (HeavyDmg, 6.4),
        (SkillDmg, 6.4),
    ];
    let tables = &mut b.echo_tables;
    tables.main_stats = [1, 3, 4]
        .map(|cost| {
            let mut row = tables.main_stats[0].clone();
            row.cost = cost;
            row.variable = mains
                .iter()
                .filter(|m| m.0 == cost)
                .map(|&(_, key, value)| StatRoll { key, value })
                .collect();
            row
        })
        .into();
    tables.substats = subs
        .map(|(key, value)| {
            let mut row = tables.substats[0].clone();
            row.odds = None;
            row.key = key;
            row.values = vec![value];
            row
        })
        .into();
    let (doc, _) = read(include_str!("interchange/tacet-stats.json"), &b);
    assert_eq!(
        doc.echoes
            .iter()
            .map(|e| {
                let m = e.main_stat.unwrap();
                (e.cost.unwrap(), m.key, m.value)
            })
            .collect::<Vec<_>>(),
        mains
    );
    assert_eq!(
        doc.echoes
            .iter()
            .flat_map(|e| e.substats.as_ref().unwrap())
            .map(|r| (r.key, r.value))
            .collect::<Vec<_>>(),
        subs
    );
    assert_eq!(doc.echoes[8].equipped_by, Some(Some(1501)));
    let f = doc.resonators[0].forte.as_ref().unwrap();
    assert_eq!(
        [f.normal, f.skill, f.circuit, f.liberation, f.intro],
        [2, 3, 4, 5, 6].map(Some)
    );
    let out = export(&doc, &b, DATE, MS, || Uuid::from_u128(1)).unwrap();
    assert_eq!(read(&out.json, &b).0, doc);
}

#[test]
fn a_changed_item_with_the_same_backup_id_can_be_stored_as_new() {
    let b = bundle();
    let (stored, _) = read(SAMPLE, &b);
    // The backup shows rank 1 where the account already has rank 2.
    let older = import(include_str!("interchange/tacet-equipped.json"), &b, fresh()).unwrap();
    let plan = plan_import(older, &stored, &b);
    assert!(plan.errors.is_empty(), "{:?}", plan.errors);
    assert_eq!(plan.after.weapons.len(), 2);
    assert_eq!(plan.after.echoes.len(), stored.echoes.len());
}
