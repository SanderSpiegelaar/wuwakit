use uuid::Uuid;
use wuwakit_schema::{
    EchoItem, EchoObservation, GameDataBundle, StatKey, StatRoll, WeaponObservation, WosDocument,
    fingerprint,
    matching::{Answer, CaptureSession, ItemMatch::*},
    parse_bundle, validate_wos_json,
};

const COPY: Uuid = Uuid::from_u128(42);

fn fixtures() -> (GameDataBundle, WosDocument) {
    let patch = parse_bundle(include_str!("../../../tests/golden/bundle/valid.json")).unwrap();
    let mut doc =
        validate_wos_json(include_str!("../../../tests/golden/patch/valid.json")).unwrap();
    let a = &mut doc.echoes[0];
    a.substats = Some(vec![]);
    a.equipped_slot = Some(1);
    a.locked = Some(true);
    a.discarded = Some(false);
    a.fingerprint = fingerprint(a);
    doc.weapons[0].rank = Some(1);
    (patch, doc)
}

fn read(e: &EchoItem) -> EchoObservation {
    EchoObservation {
        echo_id: Some(e.echo_id),
        cost: e.cost,
        sonata_id: e.sonata_id,
        rarity: e.rarity,
        main_stat: e.main_stat,
        substats: e.substats.clone(),
        level: e.level,
        equipped_by: e.equipped_by,
        equipped_slot: e.equipped_slot,
        ..Default::default()
    }
}

#[test]
fn swap_and_revisit() {
    let (patch, doc) = fixtures();
    let a = &doc.echoes[0];
    let mut b = a.clone();
    b.instance_id = COPY;
    b.equipped_by = Some(Some(1));
    b.rarity = None;
    b.fingerprint = None;
    let items = [a.clone(), b.clone()];
    let mut first = read(a);
    first.equipped_by = b.equipped_by;
    assert_eq!(first.match_item(&items, None), Known(a.instance_id));
    let changes = first.merge(a.instance_id, &items, &patch).unwrap();
    assert_eq!(changes[0].instance_id, COPY);
    assert_eq!(changes[0].equipped_by, None);
    assert_eq!(changes[1].equipped_by, b.equipped_by);
    let mut second = read(&b);
    second.equipped_by = a.equipped_by;
    let session = CaptureSession {
        seen: [a.instance_id].into(),
        ..Default::default()
    };
    assert_eq!(
        second.match_item(&changes, Some(&session)),
        Unclear(vec![COPY, a.instance_id])
    );
    let moved = second
        .resolve(Answer::Same(COPY), &changes, Some(&session), &patch)
        .unwrap();
    assert_eq!(moved.len(), 1);
    assert_eq!(moved[0].equipped_by, a.equipped_by);
    let swapped = [changes[1].clone(), moved[0].clone()];
    let revisit = read(&swapped[0]);
    assert_eq!(
        revisit.match_item(&swapped, Some(&session)),
        Known(a.instance_id)
    );
    assert!(
        revisit
            .merge(a.instance_id, &swapped, &patch)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn equal_copies_prefer_owner_then_unseen_then_unowned_then_lowest_id() {
    let (patch, doc) = fixtures();
    let a = &doc.echoes[0];
    let mut b = a
        .second_copy(COPY, &doc.echoes, &patch)
        .unwrap()
        .pop()
        .unwrap();
    assert_eq!(
        (b.equipped_by, b.equipped_slot, b.locked, b.discarded),
        (None, None, None, None)
    );
    assert_eq!(b.fingerprint, a.fingerprint);
    let mut obs = read(a);
    let session = CaptureSession {
        seen: [a.instance_id].into(),
        ..Default::default()
    };
    let choose =
        |obs: &EchoObservation, b: &EchoItem, s| obs.match_item(&[a.clone(), b.clone()], s);
    assert_eq!(choose(&obs, &b, Some(&session)), Known(a.instance_id));
    obs.equipped_by = None;
    obs.equipped_slot = None;
    assert_eq!(choose(&obs, &b, None), Known(COPY));
    let seen_copy = CaptureSession {
        seen: [COPY].into(),
        ..Default::default()
    };
    assert_eq!(choose(&obs, &b, Some(&seen_copy)), Known(a.instance_id));
    b.equipped_by = Some(Some(1));
    assert_eq!(choose(&obs, &b, None), Known(COPY));
    // A confirmed unequipped copy stays itself when it is seen again.
    let mut unequipped = a.clone();
    unequipped.equipped_by = Some(None);
    obs.equipped_by = Some(None);
    assert_eq!(
        obs.match_item(&[unequipped, b.clone()], Some(&session)),
        Known(a.instance_id)
    );
    obs.equipped_by = None;
    assert!(obs.merge(COPY, &[a.clone(), b], &patch).unwrap().is_empty());
}

fn roll(value: f64) -> StatRoll {
    StatRoll {
        key: StatKey::CritRate,
        value,
    }
}

#[test]
fn tune_selected_copy_or_wait_without_a_selection() {
    let (mut patch, doc) = fixtures();
    let mut row = patch.echo_tables.main_stats[0].clone();
    row.level = 5;
    patch.echo_tables.main_stats.push(row);
    let mut a = doc.echoes[0].clone();
    a.level = Some(5);
    a.fingerprint = fingerprint(&a);
    let mut b = a.clone();
    b.instance_id = COPY;
    b.equipped_by = Some(Some(1));
    let items = [a.clone(), b];
    let tune = EchoObservation {
        substats: Some(vec![roll(8.6)]),
        ..Default::default()
    };
    let mut session = CaptureSession::default();
    assert_eq!(tune.match_item(&items, Some(&session)), Wait);
    session.upgrade_or_tune = Some(COPY);
    assert_eq!(tune.match_item(&items, Some(&session)), Known(COPY));
    let changes = tune.merge(COPY, &items, &patch).unwrap();
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].instance_id, COPY);
    assert_eq!(changes[0].equipped_by, Some(Some(1)));
    assert_eq!(changes[0].substats, Some(vec![roll(8.6)]));
    assert_eq!(
        read(&changes[0]).match_item(&items, None),
        Unclear(vec![COPY, a.instance_id])
    );
}

#[test]
fn transducer_can_replace_rolls_only_with_five_filled_slots() {
    let (mut patch, doc) = fixtures();
    let mut row = patch.echo_tables.main_stats[0].clone();
    row.level = 25;
    patch.echo_tables.main_stats.push(row);
    let mut a = doc.echoes[0].clone();
    a.level = Some(25);
    let mut rolls = vec![roll(7.0)];
    for key in [
        StatKey::HpFlat,
        StatKey::AtkFlat,
        StatKey::DefFlat,
        StatKey::CritDmg,
    ] {
        let mut tier = patch.echo_tables.substats[0].clone();
        tier.key = key;
        patch.echo_tables.substats.push(tier);
        rolls.push(StatRoll { key, value: 7.0 });
    }
    a.substats = Some(rolls.clone());
    a.fingerprint = fingerprint(&a);
    let mut b = a.clone();
    b.instance_id = COPY;
    b.equipped_by = Some(Some(1));
    let items = [b, a.clone()];
    let mut obs = read(&a);
    rolls[0] = roll(8.6);
    obs.substats = Some(rolls[..4].to_vec());
    assert_eq!(obs.match_item(&items, None), New);
    rolls.reverse();
    obs.substats = Some(rolls);
    assert_eq!(
        obs.match_item(&items, None),
        Unclear(vec![COPY, a.instance_id])
    );
    for (read, stored) in [(None, Some(5)), (Some(5), None), (None, None)] {
        let (mut obs, mut old) = (obs.clone(), a.clone());
        (obs.rarity, old.rarity) = (read, stored);
        assert_eq!(obs.match_item(&[old], None), Unclear(vec![a.instance_id]));
    }
    let changes = obs
        .clone()
        .resolve(Answer::Same(a.instance_id), &items, None, &patch)
        .unwrap();
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].instance_id, a.instance_id);
    assert_eq!(changes[0].equipped_by, a.equipped_by);
    obs.substats.as_mut().unwrap().reverse();
    assert_eq!(obs.match_item(&changes, None), Known(a.instance_id));
}

#[test]
fn seen_item_is_not_an_earlier_state() {
    let (_, doc) = fixtures();
    let a = &doc.echoes[0];
    let mut obs = read(a);
    obs.level = Some(5);
    obs.main_stat.as_mut().unwrap().value = 2.0;
    assert_eq!(
        obs.match_item(&doc.echoes, None),
        Unclear(vec![a.instance_id])
    );
    let session = CaptureSession {
        seen: [a.instance_id].into(),
        ..Default::default()
    };
    assert_eq!(obs.match_item(&doc.echoes, Some(&session)), New);
}

#[test]
fn modifier_change_counts_as_new() {
    let (_, doc) = fixtures();
    let mut obs = read(&doc.echoes[0]);
    obs.main_stat.as_mut().unwrap().key = StatKey::HpPct;
    assert_eq!(obs.match_item(&doc.echoes, None), New);
}

#[test]
fn unclear_match_changes_nothing() {
    let (patch, doc) = fixtures();
    let a = &doc.echoes[0];
    let mut obs = read(a);
    obs.sonata_id = None;
    obs.equipped_by = None;
    obs.equipped_slot = None;
    obs.locked = Some(false);
    assert_eq!(
        obs.match_item(&doc.echoes, None),
        Unclear(vec![a.instance_id])
    );
    for answer in [
        Answer::Same(doc.echoes[1].instance_id),
        Answer::New(a.instance_id),
    ] {
        assert!(
            obs.clone()
                .resolve(answer, &doc.echoes, None, &patch)
                .is_err()
        );
    }
    let same = obs
        .clone()
        .resolve(Answer::Same(a.instance_id), &doc.echoes, None, &patch)
        .unwrap();
    let mut expected = a.clone();
    expected.locked = Some(false);
    assert_eq!(same, [expected]);
    let new = obs
        .resolve(Answer::New(COPY), &doc.echoes, None, &patch)
        .unwrap();
    assert_eq!(new.len(), 1);
    assert_eq!(new[0].instance_id, COPY);
    assert_eq!(new[0].equipped_by, None);
}

#[test]
fn identical_weapons_keep_their_owners_and_progression_checks_all_fields() {
    let (mut patch, mut doc) = fixtures();
    patch.entities.resonators[1].weapon_type = patch.entities.resonators[0].weapon_type;
    let a = doc.weapons[0].clone();
    let b = a
        .second_copy(COPY, &doc.weapons, &patch)
        .unwrap()
        .pop()
        .unwrap();
    assert_eq!(b.equipped_by, None);
    doc.weapons.push(b);
    let mut obs = WeaponObservation {
        weapon_id: Some(a.weapon_id),
        level: a.level,
        ascension: a.ascension,
        rank: a.rank,
        equipped_by: Some(Some(1204)),
    };
    assert_eq!(obs.match_item(&doc.weapons, None), Known(COPY));
    let changes = obs.clone().merge(COPY, &doc.weapons, &patch).unwrap();
    assert_eq!(changes.len(), 1);
    doc.weapons[1] = changes[0].clone();
    obs.equipped_by = a.equipped_by;
    assert_eq!(obs.match_item(&doc.weapons, None), Known(a.instance_id));
    assert!(
        obs.clone()
            .merge(a.instance_id, &doc.weapons, &patch)
            .unwrap()
            .is_empty()
    );
    obs.rank = Some(2);
    assert_eq!(
        obs.match_item(&doc.weapons, None),
        Unclear(vec![COPY, a.instance_id])
    );
    let changed = obs
        .clone()
        .resolve(Answer::Same(a.instance_id), &doc.weapons, None, &patch)
        .unwrap();
    assert_eq!(changed.len(), 1);
    assert_eq!(changed[0].instance_id, a.instance_id);
    assert_eq!(changed[0].rank, Some(2));
    obs.level = Some(2);
    obs.rank = Some(1);
    assert_eq!(obs.match_item(&changed, None), New);
}

#[test]
fn unknown_fields_do_not_rule_out_an_earlier_state() {
    let (_, mut doc) = fixtures();
    let mut obs = read(&doc.echoes[0]);
    obs.level = Some(5);
    obs.main_stat.as_mut().unwrap().value = 2.0;
    let id = doc.echoes[0].instance_id;
    doc.echoes[0].sonata_id = None;
    doc.echoes[0].substats = None;
    assert_eq!(obs.match_item(&doc.echoes, None), Unclear(vec![id]));
    doc.echoes[0].rarity = Some(4);
    assert_eq!(obs.match_item(&doc.echoes, None), New);

    let mut weapon = doc.weapons[0].clone();
    let obs = WeaponObservation {
        weapon_id: Some(weapon.weapon_id),
        level: weapon.level.map(|l| l + 1),
        ascension: weapon.ascension,
        rank: Some(1),
        equipped_by: None,
    };
    weapon.rank = None;
    assert_eq!(
        obs.match_item(&[weapon.clone()], None),
        Unclear(vec![weapon.instance_id])
    );
}
