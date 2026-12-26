use uuid::Uuid;
use wuwakit_schema::{
    EquipmentOwner, GameDataBundle, SnapshotRecord, SolverSnapshot, StatKey, StatRoll,
    UnknownField, ValidationCode::*, WosDocument, bundle::entities::Forte, parse_bundle,
    validate_wos_json,
};

fn fixture() -> (WosDocument, GameDataBundle) {
    let mut b = parse_bundle(include_str!("../../../tests/golden/bundle/valid.json")).unwrap();
    let mut doc =
        validate_wos_json(include_str!("../../../tests/golden/patch/valid.json")).unwrap();
    let hits = &mut b.entities.resonators[0].hits;
    for forte in [Forte::Normal, Forte::Circuit, Forte::Intro] {
        let mut hit = hits[0].clone();
        hit.forte = Some(forte);
        hit.id = 100 + hits.len() as u64;
        hits.push(hit);
    }
    let r = &mut doc.resonators[0];
    r.resonance_chain = Some(0);
    r.minor_nodes = Some([false; 8]);
    r.inherent_skills = Some([true, false]);
    let f = r.forte.as_mut().unwrap();
    f.normal = Some(1);
    f.circuit = Some(1);
    f.intro = Some(1);
    doc.echoes.truncate(1);
    doc.echoes[0].substats = Some(vec![]);
    doc.echoes[0].equipped_by = Some(Some(1));
    doc.echoes[0].equipped_slot = Some(1);
    doc.weapons[0].rank = Some(1);
    doc.weapons[0].equipped_by = Some(Some(1));
    (doc, b)
}

#[test]
fn missing_forte_level_is_listed() {
    let (mut doc, b) = fixture();
    doc.resonators[0].forte.as_mut().unwrap().skill = None;
    let errors = SolverSnapshot::build(&doc, &b, &[1]).unwrap_err();
    assert_eq!(
        errors,
        [UnknownField {
            record: SnapshotRecord::Resonator(1),
            path: "forte.skill".into(),
            code: MissingField
        }]
    );
    doc.resonators[0].forte = None;
    assert_eq!(SolverSnapshot::build(&doc, &b, &[1]).unwrap_err().len(), 5);
}

#[test]
fn incomplete_echo_is_left_out() {
    let (mut doc, b) = fixture();
    doc.echoes[0].substats = None;
    doc.weapons[0].rank = None;
    let result = SolverSnapshot::build(&doc, &b, &[1]).unwrap();
    assert!(result.echoes.is_empty() && result.weapons.is_empty());
    assert_eq!(
        result.unknown_fields,
        [
            UnknownField {
                record: SnapshotRecord::Echo(doc.echoes[0].instance_id),
                path: "substats".into(),
                code: MissingField
            },
            UnknownField {
                record: SnapshotRecord::Weapon(doc.weapons[0].instance_id),
                path: "rank".into(),
                code: MissingField
            }
        ]
    );
}

#[test]
fn unknown_lock_does_not_block() {
    let (mut doc, b) = fixture();
    let equipped = SolverSnapshot::build(&doc, &b, &[1]).unwrap();
    assert_eq!(equipped.echoes[0].slot, Some(1));
    doc.echoes[0].equipped_by = None;
    doc.echoes[0].equipped_slot = None;
    let mut free = doc.echoes[0].clone();
    free.instance_id = Uuid::max();
    free.equipped_by = Some(None);
    doc.echoes.push(free);
    let mut teammate = doc.resonators[0].clone();
    teammate.resonator_id = 1204;
    teammate.level = None;
    doc.resonators.push(teammate);
    let result = SolverSnapshot::build(&doc, &b, &[1]).unwrap();
    assert!(result.unknown_fields.is_empty());
    assert_eq!(result.echoes[0].owner, EquipmentOwner::Unknown);
    assert_eq!(result.echoes[0].slot, None);
    assert_eq!(result.echoes[1].owner, EquipmentOwner::Unequipped);
    assert_eq!(
        result.equipped_weapon(1).unwrap().instance_id,
        doc.weapons[0].instance_id
    );
    assert!(result.equipped_weapon(1204).is_none());
}

#[test]
fn second_main_stat_is_derived() {
    for cost in [1, 3, 4] {
        let (mut doc, mut b) = fixture();
        let mut row = b.echo_tables.main_stats[0].clone();
        row.cost = cost;
        row.rarity_stars = 4;
        row.level = 5;
        row.fixed = StatRoll {
            key: if cost == 1 {
                StatKey::HpFlat
            } else {
                StatKey::AtkFlat
            },
            value: 20.25 + f64::from(cost),
        };
        row.variable[0].value = 1.59;
        b.entities.echoes[0].cost = cost;
        doc.echoes[0].cost = Some(cost);
        doc.echoes[0].level = Some(5);
        doc.echoes[0].rarity = Some(4);
        b.echo_tables.main_stats.push(row.clone());
        let result = SolverSnapshot::build(&doc, &b, &[1]).unwrap();
        assert_eq!(result.echoes[0].second_main_stat, row.fixed);
        assert_eq!(result.echoes[0].main_stat, row.variable[0]);
    }
}

#[test]
fn unlocks_cover_incomplete_records_that_were_not_requested() {
    let (mut doc, mut b) = fixture();
    let mut other = b.entities.resonators[0].clone();
    other.id = 99;
    b.entities.resonators.push(other);
    let mut state = doc.resonators[0].clone();
    state.resonator_id = 99;
    state.forte = None;
    state.resonance_chain = Some(6);
    state.inherent_skills = None;
    doc.resonators.push(state);
    let unlocks = |doc: &WosDocument| SolverSnapshot::build(doc, &b, &[1]).unwrap().unlocks;
    let found = unlocks(&doc);
    assert_eq!(found.len(), 2);
    assert_eq!(found[1].resonator_id, 99);
    assert_eq!(found[1].resonance_chain, Some(6));
    assert_eq!(found[1].inherent_skills, None);
    doc.resonators[1].resonance_chain = Some(7);
    doc.resonators[1].level = Some(99);
    doc.resonators[1].inherent_skills = Some([false, true]);
    let found = unlocks(&doc);
    assert_eq!(found[1].resonance_chain, None);
    assert_eq!(found[1].inherent_skills, Some([false, true]));
}

#[test]
fn snapshot_ignores_input_order() {
    let (mut doc, mut b) = fixture();
    let mut other = b.entities.resonators[0].clone();
    other.id = 99;
    b.entities.resonators.push(other);
    let mut state = doc.resonators[0].clone();
    state.resonator_id = 99;
    doc.resonators.push(state);
    for id in 4..=6 {
        let mut echo = doc.echoes[0].clone();
        echo.instance_id = Uuid::from_u128(id);
        echo.equipped_by = None;
        echo.equipped_slot = None;
        let mut weapon = doc.weapons[0].clone();
        weapon.instance_id = Uuid::from_u128(id + 10);
        weapon.equipped_by = None;
        if id > 4 {
            echo.level = None;
            weapon.rank = None;
        }
        doc.echoes.push(echo);
        doc.weapons.push(weapon);
    }
    let bytes = |doc: &WosDocument, ids: &[u32]| {
        serde_json::to_vec(&SolverSnapshot::build(doc, &b, ids).unwrap()).unwrap()
    };
    let original = bytes(&doc, &[99, 1]);
    doc.echoes.reverse();
    doc.weapons.rotate_left(1);
    doc.resonators.reverse();
    assert_eq!(original, bytes(&doc, &[1, 99]));
}

#[test]
fn invalid_records_are_identified_and_excluded() {
    let (mut doc, b) = fixture();
    doc.echoes[0].main_stat.as_mut().unwrap().value = 10.0;
    doc.weapons[0].weapon_id = 999;
    let result = SolverSnapshot::build(&doc, &b, &[1]).unwrap();
    assert!(result.echoes.is_empty() && result.weapons.is_empty());
    assert_eq!(
        result
            .unknown_fields
            .iter()
            .map(|f| (f.path.as_str(), f.code))
            .collect::<Vec<_>>(),
        [
            ("mainStat.value", InvalidStatValue),
            ("weaponId", UnknownPatchId)
        ]
    );
    doc.resonators[0].resonance_chain = Some(7);
    assert_eq!(
        SolverSnapshot::build(&doc, &b, &[1]).unwrap_err()[0].code,
        InvalidResonanceChain
    );
}

#[test]
fn ambiguous_ownership_and_requests_are_reported() {
    let (mut doc, b) = fixture();
    let mut weapon = doc.weapons[0].clone();
    weapon.instance_id = Uuid::max();
    doc.weapons.push(weapon);
    let result = SolverSnapshot::build(&doc, &b, &[1]).unwrap();
    assert!(result.weapons.is_empty());
    assert_eq!(result.unknown_fields.len(), 2);
    assert!(
        result
            .unknown_fields
            .iter()
            .all(|f| f.code == DuplicateWeaponOwner)
    );
    doc.weapons[1].equipped_by = Some(Some(1204));
    doc.weapons[1].instance_id = doc.weapons[0].instance_id;
    let errors = SolverSnapshot::build(&doc, &b, &[1, 999, 1]).unwrap_err();
    assert_eq!(
        errors.iter().map(|f| f.code).collect::<Vec<_>>(),
        [DuplicateResonator, UnknownPatchId, DuplicateInstanceId]
    );
}

#[test]
fn a_weapon_of_another_type_is_reported_and_left_out() {
    let (doc, mut b) = fixture();
    let owner = doc.weapons[0].equipped_by.flatten().unwrap();
    for r in &mut b.entities.resonators {
        if r.id == owner {
            r.weapon_type = wuwakit_schema::bundle::entities::WeaponType::Gauntlets;
        }
    }
    let result = SolverSnapshot::build(&doc, &b, &[]).unwrap();
    assert!(result.weapons.is_empty());
    assert!(
        result
            .unknown_fields
            .iter()
            .any(|f| f.code == WrongWeaponType && f.path == "equippedBy")
    );
}
