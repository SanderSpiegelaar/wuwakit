use serde_json::{from_value, json};
use uuid::Uuid;
use wuwakit_schema::{
    EchoObservation, GameDataBundle, ResonatorObservation, ValidationCode, WeaponObservation,
    WosDocument, fingerprint, parse_bundle, validate_wos_json,
};

fn fixtures() -> (GameDataBundle, WosDocument) {
    let patch = parse_bundle(include_str!("../../../tests/golden/bundle/valid.json")).unwrap();
    let mut doc =
        validate_wos_json(include_str!("../../../tests/golden/patch/valid.json")).unwrap();
    doc.echoes[0].equipped_slot = Some(1);
    doc.echoes[1].equipped_by = Some(Some(1));
    doc.echoes[1].equipped_slot = Some(1);
    (patch, doc)
}

#[test]
fn swap_clears_the_displaced_claim_before_filling_the_other_slot() {
    let (patch, doc) = fixtures();
    let a = &doc.echoes[0];
    let b = &doc.echoes[1];
    let move_to = |owner| EchoObservation {
        equipped_by: Some(Some(owner)),
        equipped_slot: Some(1),
        ..Default::default()
    };
    let changes = move_to(1)
        .merge(a.instance_id, &doc.echoes, &patch)
        .unwrap();
    let mut displaced = b.clone();
    displaced.equipped_by = None;
    displaced.equipped_slot = None;
    let mut moved = a.clone();
    moved.equipped_by = Some(Some(1));
    assert_eq!(changes, [displaced, moved]);
    let second = move_to(1204)
        .merge(b.instance_id, &changes, &patch)
        .unwrap();
    let mut expected = b.clone();
    expected.equipped_by = Some(Some(1204));
    assert_eq!(second, [expected]);
}

#[test]
fn bag_keeps_slot_only_for_the_same_owner_and_revisits_are_silent() {
    let (patch, doc) = fixtures();
    let id = doc.echoes[0].instance_id;
    let bag: EchoObservation = from_value(json!({"equippedBy":1204,"locked":false})).unwrap();
    let changed = bag.clone().merge(id, &doc.echoes, &patch).unwrap();
    assert_eq!(changed[0].equipped_slot, Some(1));
    assert_eq!(changed[0].locked, Some(false));
    assert!(bag.merge(id, &changed, &patch).unwrap().is_empty());
    let moved: EchoObservation = from_value(json!({"equippedBy":1})).unwrap();
    let changes = moved.merge(id, &doc.echoes, &patch).unwrap();
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].equipped_slot, None);
}

#[test]
fn explicit_null_unequips_and_an_absent_owner_preserves_it() {
    let (patch, doc) = fixtures();
    let id = doc.echoes[0].instance_id;
    let unequip: EchoObservation = from_value(json!({"equippedBy":null})).unwrap();
    let changes = unequip.merge(id, &doc.echoes, &patch).unwrap();
    assert_eq!(changes[0].equipped_by, Some(None));
    assert_eq!(changes[0].equipped_slot, None);
    assert!(
        EchoObservation::default()
            .merge(id, &changes, &patch)
            .unwrap()
            .is_empty()
    );
    assert!(from_value::<EchoObservation>(json!({"locked":null})).is_err());
    assert!(from_value::<EchoObservation>(json!({"instanceId":id})).is_err());
}

#[test]
fn weapon_move_displaces_only_the_previous_weapon() {
    let (mut patch, mut doc) = fixtures();
    patch.entities.resonators[1].weapon_type = patch.entities.resonators[0].weapon_type;
    let mut second = doc.weapons[0].clone();
    second.instance_id = Uuid::from_u128(4);
    second.equipped_by = Some(Some(1204));
    doc.weapons.push(second.clone());
    let read: WeaponObservation = from_value(json!({"equippedBy":1})).unwrap();
    let changes = read
        .clone()
        .merge(second.instance_id, &doc.weapons, &patch)
        .unwrap();
    doc.weapons[0].equipped_by = None;
    doc.weapons[1].equipped_by = Some(Some(1));
    assert_eq!(changes, doc.weapons);
    assert!(
        read.merge(second.instance_id, &changes, &patch)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn forte_preserves_attributes_and_unread_skills() {
    let (patch, mut doc) = fixtures();
    let expected = doc.resonators.clone();
    doc.resonators[0].forte.as_mut().unwrap().skill = None;
    let read: ResonatorObservation = from_value(json!({"forte":{"skill":1}})).unwrap();
    let changes = read.clone().merge(1, &doc.resonators, &patch).unwrap();
    assert_eq!(changes, expected);
    assert!(read.merge(1, &changes, &patch).unwrap().is_empty());
}

#[test]
fn fingerprint_appears_when_the_last_input_is_read() {
    let (patch, doc) = fixtures();
    let id = doc.echoes[0].instance_id;
    let read: EchoObservation = from_value(json!({"substats":[]})).unwrap();
    let changes = read.merge(id, &doc.echoes, &patch).unwrap();
    assert!(changes[0].fingerprint.is_some());
    assert_eq!(changes[0].fingerprint, fingerprint(&changes[0]));
    assert_eq!(changes[0].equipped_slot, Some(1));
}

#[test]
fn invalid_claim_returns_only_errors_and_new_items_require_catalog_ids() {
    let (patch, doc) = fixtures();
    let id = Uuid::from_u128(5);
    for (fields, code) in [
        (json!({}), ValidationCode::MissingField),
        (json!({"echoId":3,"cost":2}), ValidationCode::InvalidCost),
        (json!({"echoId":99999}), ValidationCode::UnknownPatchId),
    ] {
        let mut read: EchoObservation = from_value(fields).unwrap();
        read.equipped_by = Some(Some(1));
        read.equipped_slot = Some(1);
        assert_eq!(
            read.merge(id, &doc.echoes, &patch).unwrap_err()[0].code,
            code
        );
    }
    let read: EchoObservation = from_value(json!({"echoId":3})).unwrap();
    let new = read.merge(id, &doc.echoes, &patch).unwrap();
    assert_eq!(
        serde_json::to_value(&new[0]).unwrap(),
        json!({"instanceId":id,"echoId":3})
    );
}
