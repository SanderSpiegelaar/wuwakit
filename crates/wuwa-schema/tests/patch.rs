use wuwakit_schema::{
    GameDataBundle, MaterialBalance, StatKey, StatRoll, ValidationCode::*, ValidationError,
    WosDocument, parse_bundle, validate_wos_json,
};

fn bundle() -> GameDataBundle {
    parse_bundle(include_str!("../../../tests/golden/bundle/valid.json")).unwrap()
}

fn valid() -> WosDocument {
    validate_wos_json(include_str!("../../../tests/golden/patch/valid.json")).unwrap()
}

fn failures(
    result: Result<(), Vec<ValidationError>>,
) -> Vec<(wuwakit_schema::ValidationCode, String)> {
    result
        .unwrap_err()
        .into_iter()
        .map(|e| (e.code, e.path))
        .collect()
}

#[test]
fn patch_goldens_pass_structural_validation() {
    let b = bundle();
    let doc = valid();
    for echo in doc.echoes {
        echo.validate_against_patch(&b).unwrap();
    }
    doc.weapons[0].validate_against_patch(&b).unwrap();
    doc.resonators[0].validate_against_patch(&b).unwrap();
    let bad = validate_wos_json(include_str!("../../../tests/golden/patch/invalid.json")).unwrap();
    for (result, code, path) in [
        (
            bad.echoes[0].validate_against_patch(&b),
            InvalidStatValue,
            "substats[0].value",
        ),
        (
            bad.weapons[0].validate_against_patch(&b),
            UnknownPatchId,
            "weaponId",
        ),
        (
            bad.resonators[0].validate_against_patch(&b),
            InvalidLevel,
            "forte.skill",
        ),
    ] {
        assert_eq!(failures(result), [(code, path.into())]);
    }
}

#[test]
fn catalog_and_owners() {
    let mut b = bundle();
    let mut doc = valid();
    let echo = &mut doc.echoes[0];
    echo.echo_id = 999;
    echo.sonata_id = Some(999);
    echo.equipped_by = Some(Some(999));
    assert_eq!(
        failures(echo.validate_against_patch(&b)),
        ["echoId", "sonataId", "equippedBy"].map(|p| (UnknownPatchId, p.into()))
    );
    echo.echo_id = 3;
    echo.equipped_by = None;
    echo.cost = Some(4);
    b.entities.echoes[0].sonata_ids.clear();
    echo.sonata_id = Some(5);
    assert_eq!(
        failures(echo.validate_against_patch(&b)),
        [
            (InvalidCost, "cost".into()),
            (InvalidSonata, "sonataId".into())
        ]
    );
    doc.weapons[0].equipped_by = Some(Some(999));
    doc.resonators[0].resonator_id = 999;
    let mut material = MaterialBalance {
        item_id: 6,
        quantity: 0,
    };
    material.validate_against_patch(&b).unwrap();
    material.item_id = 999;
    for (result, path) in [
        (doc.weapons[0].validate_against_patch(&b), "equippedBy"),
        (doc.resonators[0].validate_against_patch(&b), "resonatorId"),
        (material.validate_against_patch(&b), "itemId"),
    ] {
        assert_eq!(failures(result), [(UnknownPatchId, path.into())]);
    }
}

#[test]
fn main_stat_uses_catalog_cost_and_only_variable_rolls() {
    let b = bundle();
    let mut echo = valid().echoes.remove(0);
    echo.cost = None;
    echo.level = None;
    echo.validate_against_patch(&b).unwrap();
    echo.main_stat = Some(b.echo_tables.main_stats[0].fixed);
    for level in [None, Some(0)] {
        echo.level = level;
        assert_eq!(
            failures(echo.validate_against_patch(&b)),
            [(InvalidMainStat, "mainStat.key".into())]
        );
    }
    echo.rarity = None;
    assert_eq!(
        failures(echo.validate_against_patch(&b)),
        [(InvalidMainStat, "mainStat.key".into())]
    );
}

#[test]
fn unknown_rarity_needs_one_rarity_for_the_whole_echo() {
    let b = bundle();
    let mut echo = valid().echoes.remove(0);
    echo.rarity = None;
    echo.main_stat = None;
    // In the bundle, 6 is a four-star tier, 8.6 a five-star tier, and 9 neither.
    for (level, value, ok) in [
        (Some(20), 6.0, true),
        (None, 6.0, true),
        (Some(25), 6.0, false),
        (Some(25), 8.6, true),
        (Some(20), 9.0, false),
    ] {
        echo.level = level;
        echo.substats = Some(vec![StatRoll {
            key: StatKey::CritRate,
            value,
        }]);
        let result = echo.validate_against_patch(&b);
        assert_eq!(result.is_ok(), ok, "{level:?} {value}: {result:?}");
    }
    echo.level = Some(0);
    let catalog = b.entities.echoes.iter().find(|e| e.id == echo.echo_id);
    let cost = catalog.unwrap().cost;
    let mut rows = b.echo_tables.main_stats.iter();
    echo.main_stat = Some(rows.find(|r| r.cost == cost).unwrap().variable[0]);
    echo.substats = None;
    echo.validate_against_patch(&b).unwrap();
    echo.main_stat.as_mut().unwrap().value += 1.0;
    assert_eq!(
        failures(echo.validate_against_patch(&b)),
        [(InvalidStatValue, "mainStat.value".into())]
    );
}

#[test]
fn displayed_values_are_truncated_without_changing_the_observation() {
    let mut b = bundle();
    let mut echo = valid().echoes.remove(0);
    echo.level = Some(11);
    echo.cost = Some(3);
    b.entities.echoes[0].cost = 3;
    b.echo_tables.main_stats[0].cost = 3;
    b.echo_tables.main_stats[0].level = 11;
    for (key, exact, shown, wrong) in [
        (StatKey::HavocDmg, 16.56, 16.5, 16.6),
        (StatKey::CritRate, 12.15, 12.1, 12.2),
        (StatKey::AtkPct, 8.6, 8.600000001, 8.5),
        (StatKey::DefPct, 41.8_f64.next_down(), 41.8, 41.7),
        (StatKey::HpFlat, 1185.6, 1185.0, 1186.0),
    ] {
        b.echo_tables.main_stats[0].variable[0] = StatRoll { key, value: exact };
        echo.main_stat = Some(StatRoll { key, value: shown });
        echo.validate_against_patch(&b).unwrap();
        echo.main_stat = Some(StatRoll { key, value: wrong });
        assert_eq!(
            failures(echo.validate_against_patch(&b)),
            [(InvalidStatValue, "mainStat.value".into())]
        );
        assert_eq!(echo.main_stat.unwrap().value, wrong);
    }
}

#[test]
fn absent_tables_are_distinct_from_illegal_rolls() {
    let mut b = bundle();
    let mut doc = valid();
    let echo = &mut doc.echoes[0];
    for (rarity, level) in [(4, 0), (5, 1)] {
        echo.rarity = Some(rarity);
        echo.level = Some(level);
        assert_eq!(
            failures(echo.validate_against_patch(&b)),
            [(MissingPatchData, "mainStat".into())]
        );
    }
    let echo = &mut doc.echoes[1];
    echo.rarity = Some(4);
    assert_eq!(
        failures(echo.validate_against_patch(&b)),
        [(InvalidStatValue, "substats[0].value".into())]
    );
    b.echo_tables.substats.clear();
    assert_eq!(
        failures(echo.validate_against_patch(&b)),
        [(MissingPatchData, "substats[0].value".into())]
    );
    echo.substats = Some(vec![]);
    echo.validate_against_patch(&b).unwrap();
}

#[test]
fn progression_requires_a_single_row_matching_known_fields() {
    let mut b = bundle();
    macro_rules! progression {
        ($items:ident) => {{
            let rows = &mut b.entities.$items[0].levels;
            let mut row = rows[0].clone();
            row.level = 2;
            row.ascension = 1;
            rows.push(row);
            let mut item = valid().$items.remove(0);
            for (level, ascension) in [
                (None, None),
                (Some(2), None),
                (None, Some(1)),
                (Some(2), Some(1)),
            ] {
                item.level = level;
                item.ascension = ascension;
                item.validate_against_patch(&b).unwrap();
            }
            for (level, ascension, code, path) in [
                (Some(3), None, InvalidLevel, "level"),
                (None, Some(2), InvalidAscension, "ascension"),
                (Some(1), Some(1), InvalidAscension, "ascension"),
            ] {
                item.level = level;
                item.ascension = ascension;
                assert_eq!(
                    failures(item.validate_against_patch(&b)),
                    [(code, path.into())]
                );
            }
        }};
    }
    progression!(weapons);
    progression!(resonators);
}

#[test]
fn forte_uses_each_columns_own_hit_table() {
    let mut b = bundle();
    let hits = &mut b.entities.resonators[0].hits;
    let next = hits[0].levels[0].clone();
    hits[0].levels.push(next);
    let mut r = valid().resonators.remove(0);
    r.forte.as_mut().unwrap().skill = Some(2);
    r.validate_against_patch(&b).unwrap();
    let f = r.forte.as_mut().unwrap();
    f.normal = Some(1);
    f.skill = Some(0);
    f.circuit = Some(1);
    f.liberation = Some(2);
    f.intro = Some(1);
    assert_eq!(
        failures(r.validate_against_patch(&b)),
        [
            (MissingPatchData, "forte.normal".into()),
            (InvalidLevel, "forte.skill".into()),
            (MissingPatchData, "forte.circuit".into()),
            (InvalidLevel, "forte.liberation".into()),
            (MissingPatchData, "forte.intro".into()),
        ]
    );
}

#[test]
fn missing_progression_rows_are_not_illegal_levels() {
    let mut b = bundle();
    let mut weapon = valid().weapons.remove(0);
    weapon.level = Some(2);
    weapon.ascension = None;
    let rows = &mut b.entities.weapons[0].levels;
    let mut later = rows[0].clone();
    later.level = 3;
    rows.push(later);
    assert_eq!(
        failures(weapon.validate_against_patch(&b)),
        [(MissingPatchData, "level".into())]
    );
    b.entities.weapons[0].levels.clear();
    assert_eq!(
        failures(weapon.validate_against_patch(&b)),
        [(MissingPatchData, "level".into())]
    );
}
