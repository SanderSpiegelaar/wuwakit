use serde::{Serialize, de::DeserializeOwned};
use serde_json::{from_str, json, to_string};
use uuid::Uuid;
use wuwakit_schema::{
    GameDataBundle, SnapshotRecord, ValidationCode, WosDocument, fingerprint, import::*,
    parse_bundle, validate_wos_json,
};

fn fixtures() -> (GameDataBundle, WosDocument) {
    let patch = parse_bundle(include_str!("../../../tests/golden/bundle/valid.json")).unwrap();
    let mut doc =
        validate_wos_json(include_str!("../../../tests/golden/patch/valid.json")).unwrap();
    doc.echoes[0].substats = Some(vec![]);
    doc.echoes[0].equipped_slot = Some(1);
    doc.echoes[0].fingerprint = fingerprint(&doc.echoes[0]);
    (patch, doc)
}

fn empty(doc: &WosDocument) -> WosDocument {
    WosDocument {
        echoes: vec![],
        weapons: vec![],
        resonators: vec![],
        ..doc.clone()
    }
}

fn wire<T: Serialize + DeserializeOwned>(value: &T) -> T {
    from_str(&to_string(value).unwrap()).unwrap()
}

fn wos(doc: &WosDocument) -> ImportSource {
    ImportSource::Wos {
        json: export_wos(doc).unwrap(),
    }
}

#[test]
fn repeat_import_changes_nothing() {
    let (patch, mut doc) = fixtures();
    let mut copy = doc.echoes[0].clone();
    copy.instance_id = Uuid::from_u128(4);
    copy.equipped_by = Some(None);
    copy.equipped_slot = None;
    copy.fingerprint = None;
    doc.echoes.push(copy);
    let initial = empty(&doc);
    let plan = wire(&plan_import(wos(&doc), &initial, &patch));
    assert_eq!(plan.matches.len(), 5);
    assert_eq!(plan.apply(&initial, &[], &patch).unwrap(), doc);
    let again = plan_import(wos(&doc), &doc, &patch);
    assert!(again.changed.is_empty());
    assert!(
        again
            .matches
            .iter()
            .all(|m| matches!(m, ImportMatch::Matched { .. }))
    );
    assert_eq!(again.apply(&doc, &[], &patch).unwrap(), doc);
}

#[test]
fn partial_build_keeps_other_items() {
    let (patch, doc) = fixtures();
    let mut partial = empty(&doc);
    partial.echoes.push(
        serde_json::from_value(json!({
            "instanceId":doc.echoes[0].instance_id,"echoId":3,"equippedBy":null
        }))
        .unwrap(),
    );
    partial.resonators.push(
        serde_json::from_value(json!({"resonatorId":1,"resonanceChain":2,"forte":{"skill":1}}))
            .unwrap(),
    );
    let plan = plan_import(wos(&partial), &doc, &patch);
    let mut expected = doc.clone();
    expected.echoes[0].equipped_by = Some(None);
    expected.echoes[0].equipped_slot = None;
    expected.resonators[0].resonance_chain = Some(2);
    assert_eq!(plan.before, doc);
    assert_eq!(plan.after, expected);
    assert_eq!(plan.changed.len(), 2);
    assert_eq!(plan.apply(&doc, &[], &patch).unwrap(), expected);
}

#[test]
fn malformed_record_applies_nothing() {
    let (patch, mut doc) = fixtures();
    let initial = empty(&doc);
    doc.weapons[0].weapon_id = 99999;
    let plan = plan_import(wos(&doc), &initial, &patch);
    assert_eq!(plan.errors[0].path, "weapons[0].weaponId");
    assert_eq!(plan.after, initial);
    assert!(plan.apply(&initial, &[], &patch).is_err());
    let mut raw = serde_json::to_value(doc).unwrap();
    raw["echoes"][0]["extra"] = json!(1);
    let plan = plan_import(
        ImportSource::Wos {
            json: raw.to_string(),
        },
        &initial,
        &patch,
    );
    assert_eq!(plan.unsupported_fields, ["echoes[0].extra"]);
    assert!(plan.apply(&initial, &[], &patch).is_err());
}

#[test]
fn answers_are_bound_to_candidates_and_account_content() {
    let (patch, doc) = fixtures();
    let mut records = empty(&doc);
    let mut item = doc.weapons[0].clone();
    let row = Uuid::from_u128(5);
    item.instance_id = row;
    item.rank = Some(2);
    records.weapons.push(item);
    let plan = wire(&plan_import(
        ImportSource::Observations {
            records,
            unsupported_fields: vec!["team[0].rotation".into()],
        },
        &doc,
        &patch,
    ));
    assert_eq!(plan.unsupported_fields, ["team[0].rotation"]);
    assert!(matches!(plan.matches[..], [ImportMatch::Unclear { .. }]));
    assert!(plan.apply(&doc, &[], &patch).is_err());
    assert!(
        plan.apply(&doc, &[ImportAnswer::Same { row, target: row }], &patch)
            .is_err()
    );
    let target = doc.weapons[0].instance_id;
    let answers = wire(&[ImportAnswer::Same { row, target }]);
    let reviewed = wire(&plan.review(&answers, &patch).unwrap());
    assert_eq!(reviewed.changed, [SnapshotRecord::Weapon(target)]);
    assert_eq!(
        reviewed.apply(&doc, &answers, &patch).unwrap().weapons[0].rank,
        Some(2)
    );
    let added = plan
        .apply(&doc, &[ImportAnswer::New { row }], &patch)
        .unwrap();
    assert_eq!(added.weapons.len(), 2);
    assert_eq!(added.weapons[0].equipped_by, None);
    let mut stale = doc.clone();
    stale.echoes[1].locked = Some(true);
    assert!(plan.apply(&stale, &answers, &patch).is_err());
    let mut forged = reviewed;
    forged.after.weapons.clear();
    assert!(forged.apply(&doc, &answers, &patch).is_err());
}

#[test]
fn surplus_copy_is_new_and_two_rows_cannot_claim_one_slot() {
    let (patch, doc) = fixtures();
    let mut records = empty(&doc);
    for id in [5, 6] {
        let mut item = doc.echoes[0].clone();
        item.instance_id = Uuid::from_u128(id);
        item.equipped_slot = None;
        records.echoes.push(item);
    }
    let plan = plan_import(wos(&records), &doc, &patch);
    assert!(matches!(
        plan.matches[..],
        [ImportMatch::Matched { .. }, ImportMatch::New { .. }]
    ));
    assert_eq!(plan.after.echoes.len(), doc.echoes.len() + 1);
    for e in &mut records.echoes {
        e.equipped_slot = Some(2);
    }
    let plan = plan_import(
        ImportSource::Wos {
            json: to_string(&records).unwrap(),
        },
        &doc,
        &patch,
    );
    assert_eq!(plan.errors[0].code, ValidationCode::DuplicateEchoSlot);
    assert!(plan.apply(&doc, &[], &patch).is_err());
}

#[test]
fn preview_includes_displacement_and_preserves_swaps() {
    let (patch, mut doc) = fixtures();
    doc.echoes[1].equipped_by = Some(Some(1204));
    doc.echoes[1].equipped_slot = Some(2);
    let mut records = empty(&doc);
    records.echoes.push(doc.echoes[0].clone());
    records.echoes[0].equipped_slot = Some(2);
    let plan = plan_import(wos(&records), &doc, &patch);
    assert_eq!(plan.changed.len(), 2);
    assert_eq!(plan.after.echoes[1].equipped_by, None);
    assert_eq!(plan.after.echoes[1].equipped_slot, None);
    records.echoes.push(doc.echoes[1].clone());
    records.echoes[1].equipped_slot = Some(1);
    let plan = plan_import(wos(&records), &doc, &patch);
    assert_eq!(
        plan.apply(&doc, &[], &patch).unwrap().echoes,
        records.echoes
    );
}

#[test]
fn answers_cannot_reuse_one_target_or_skip_a_row() {
    let (patch, doc) = fixtures();
    let mut records = empty(&doc);
    let target = doc.weapons[0].instance_id;
    let answers = [5, 6].map(|n| {
        let row = Uuid::from_u128(n);
        let mut weapon = doc.weapons[0].clone();
        weapon.instance_id = row;
        weapon.equipped_by = None;
        records.weapons.push(weapon);
        ImportAnswer::Same { row, target }
    });
    let plan = plan_import(wos(&records), &doc, &patch);
    assert_eq!(plan.matches.len(), 2);
    assert!(plan.apply(&doc, &answers[..1], &patch).is_err());
    let errors = plan.apply(&doc, &answers, &patch).unwrap_err();
    assert_eq!(errors[0].path, "weapons[1]");
    assert_eq!(plan.after, doc);
}

#[test]
fn identical_copies_repeat_with_fresh_ids() {
    let (patch, doc) = fixtures();
    let mut records = empty(&doc);
    for id in [5, 6] {
        let mut item = doc.echoes[0].clone();
        item.instance_id = Uuid::from_u128(id);
        item.equipped_by = Some(None);
        item.equipped_slot = None;
        records.echoes.push(item);
    }
    let observed = |records: &WosDocument| ImportSource::Observations {
        records: records.clone(),
        unsupported_fields: vec![],
    };
    let bag = empty(&doc);
    let saved = plan_import(observed(&records), &bag, &patch)
        .apply(&bag, &[], &patch)
        .unwrap();
    assert_eq!(saved.echoes.len(), 2);
    for (item, id) in records.echoes.iter_mut().zip([7, 8]) {
        item.instance_id = Uuid::from_u128(id);
    }
    let again = plan_import(observed(&records), &saved, &patch);
    assert!(again.changed.is_empty());
    assert_eq!(again.apply(&saved, &[], &patch).unwrap(), saved);
}

#[test]
fn identical_copies_keep_their_owners_in_any_row_order() {
    let (patch, doc) = fixtures();
    let mut stored = empty(&doc);
    for (id, owner) in [(5, 1204), (6, 1)] {
        let mut item = doc.echoes[0].clone();
        item.instance_id = Uuid::from_u128(id);
        item.equipped_by = Some(Some(owner));
        item.equipped_slot = None;
        stored.echoes.push(item);
    }
    let mut records = stored.clone();
    records.echoes[0].instance_id = Uuid::from_u128(7);
    records.echoes[0].equipped_by = None;
    records.echoes[1].instance_id = Uuid::from_u128(8);
    records.echoes[1].equipped_by = Some(Some(1204));
    for _ in 0..2 {
        let plan = plan_import(
            ImportSource::Observations {
                records: records.clone(),
                unsupported_fields: vec![],
            },
            &stored,
            &patch,
        );
        assert_eq!(plan.apply(&stored, &[], &patch).unwrap(), stored);
        records.echoes.reverse();
    }
}

#[test]
fn a_source_without_slots_never_leaves_more_than_five_echoes_on_one_owner() {
    let (patch, mut doc) = fixtures();
    let owner = doc.echoes[0].equipped_by;
    let mut records = empty(&doc);
    let mut answers = vec![];
    for n in 0..5u8 {
        let mut stored = doc.echoes[0].clone();
        stored.instance_id = Uuid::from_u128(100 + u128::from(n));
        stored.equipped_slot = Some(n + 1);
        doc.echoes.push(stored);
        let row = Uuid::from_u128(200 + u128::from(n));
        records.echoes.push(
            serde_json::from_value(json!({
                "instanceId":row,"echoId":doc.echoes[0].echo_id,"equippedBy":owner
            }))
            .unwrap(),
        );
        answers.push(ImportAnswer::New { row });
    }
    doc.echoes.remove(0);
    // A row that matches a stored copy but does not know its owner makes no claim.
    let mut unclaimed = doc.echoes[1].clone();
    unclaimed.instance_id = Uuid::from_u128(300);
    (unclaimed.equipped_by, unclaimed.equipped_slot) = (None, None);
    records.echoes.push(unclaimed);
    let source = ImportSource::Observations {
        records,
        unsupported_fields: vec![],
    };
    let after = plan_import(source, &doc, &patch)
        .apply(&doc, &answers, &patch)
        .unwrap();
    let owned = |n: u128| {
        let id = Uuid::from_u128(n);
        after.echoes.iter().find(|e| e.instance_id == id).unwrap()
    };
    assert!((200..205).all(|n| owned(n).equipped_by == owner));
    assert!((100..105).all(|n| owned(n).equipped_by.is_none() && owned(n).equipped_slot.is_none()));
}

#[test]
fn displaced_echo_keeps_explicit_owner_in_either_order() {
    let (patch, mut doc) = fixtures();
    doc.echoes[1].equipped_by = Some(Some(1204));
    doc.echoes[1].equipped_slot = Some(2);
    let mut records = doc.clone();
    records.echoes[0].equipped_slot = Some(2);
    records.echoes[1].equipped_slot = None;
    for _ in 0..2 {
        let after = plan_import(wos(&records), &doc, &patch)
            .apply(&doc, &[], &patch)
            .unwrap();
        assert_eq!(after.echoes[0].equipped_slot, Some(2));
        assert_eq!(after.echoes[1].equipped_by, Some(Some(1204)));
        assert_eq!(after.echoes[1].equipped_slot, None);
        records.echoes.reverse();
    }
}

#[test]
fn overfilled_export_keeps_only_confirmed_slots() {
    let (patch, doc) = fixtures();
    let mut records = empty(&doc);
    for id in 1..=6 {
        let mut echo = doc.echoes[0].clone();
        echo.instance_id = Uuid::from_u128(id);
        echo.equipped_slot = None;
        records.echoes.push(echo);
    }
    for slot in [None, Some(1)] {
        records.echoes[0].equipped_slot = slot;
        for current in [&empty(&doc), &records] {
            let after = plan_import(wos(&records), current, &patch)
                .apply(current, &[], &patch)
                .unwrap();
            assert_eq!(after.echoes.len(), 6);
            assert_eq!(after.echoes[0].equipped_slot, slot);
            assert_eq!(after.echoes[0].equipped_by, slot.map(|_| Some(1204)));
            assert!(after.echoes[1..].iter().all(|e| e.equipped_by.is_none()));
        }
    }
    // A file that says nothing about this owner changes nothing.
    let after = plan_import(wos(&empty(&doc)), &records, &patch)
        .apply(&records, &[], &patch)
        .unwrap();
    assert_eq!(after.echoes, records.echoes);
}
