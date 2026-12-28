#[path = "../../wuwa-formulas/tests/data/augusta.rs"]
mod data;

use uuid::Uuid;
use wuwakit_formulas::effects::Build;
use wuwakit_schema::{
    BuildResult, EquipmentOwner, GameDataBundle, SnapshotRecord, SolverEcho, SolverSnapshot,
    SolverUnlocks, StatKey, UnknownField, ValidationCode,
    bundle::{
        effects::ActiveBuff, entities::Element, resonator_defaults::DefaultScore,
        scenarios::HitReference,
    },
};
use wuwakit_solver::search::{FastSearch, Search, compare, exhaustive};

const AUGUSTA: u32 = 1306;

fn copy(e: &SolverEcho, id: u128) -> SolverEcho {
    SolverEcho {
        instance_id: Uuid::from_u128(id),
        echo_id: e.echo_id,
        sonata_id: e.sonata_id,
        cost: e.cost,
        rarity: e.rarity,
        level: e.level,
        main_stat: e.main_stat,
        second_main_stat: e.second_main_stat,
        substats: e.substats.clone(),
        owner: EquipmentOwner::Unequipped,
        fingerprint: String::new(),
        slot: None,
    }
}

fn fixture() -> (GameDataBundle, SolverSnapshot) {
    let (mut b, mut s) = data::fixture();
    (b.entities, b.echo_tables.main_stats) =
        serde_json::from_str(include_str!("../../wuwa-formulas/tests/kits/patch.json")).unwrap();
    for (echo, index) in s.echoes.iter_mut().zip([0, 3, 4, 5, 6]) {
        echo.echo_id = b.entities.echoes[index].id;
        echo.sonata_id = if matches!(index, 3 | 4) { 3 } else { 20 };
    }
    s.weapons[0].owner = EquipmentOwner::Equipped(AUGUSTA);
    let default = &mut b.resonator_defaults[0];
    default.resonator_id = AUGUSTA;
    default.required_sonata_id = Some(20);
    default.energy_regen_floor_pct = 100.;
    default.crit_rate_floor_pct = 0.;
    b.combat_constants.enemies[0]
        .resistances_pct
        .insert(Element::Electro, 10.);
    let scenario = &mut b.scenarios[0];
    scenario.resonator_ids = vec![AUGUSTA];
    scenario.hits.truncate(1);
    let hit = &mut scenario.hits[0];
    hit.resonator_id = AUGUSTA;
    hit.hit = HitReference::Resonator { hit_id: 1306001001 };
    hit.active_buffs.clear();
    (b, s)
}

#[test]
fn three_plus_two_and_identical_weapons_are_order_independent() {
    let (b, mut s) = fixture();
    let mut other = data::fixture().1.weapons.remove(0);
    other.instance_id = Uuid::from_u128(1);
    other.owner = EquipmentOwner::Unequipped;
    s.weapons.push(other);
    let request = Search {
        top: 50,
        ..Default::default()
    };
    let result = exhaustive(&b, &s, AUGUSTA, &request).unwrap();
    // Three required pieces, any subset of the other two, each main and weapon.
    assert_eq!(result.builds.len(), 2 * (3 + 4 + 4 + 5));
    let best = &result.builds[0];
    assert_eq!(best.loadout.weapon_instance_id, s.weapons[0].instance_id);
    assert_eq!(best.loadout.echo_instance_ids.iter().flatten().count(), 5);
    assert_eq!(best.score, best.proposed_dps);
    assert!(best.current.as_ref().unwrap().dps_gain_pct.unwrap() > 0.);
    assert!(best.stat_delta.unwrap()[StatKey::AtkFlat] > 0.);
    s.weapons.reverse();
    s.echoes.reverse();
    assert_eq!(result, exhaustive(&b, &s, AUGUSTA, &request).unwrap());
}

#[test]
fn partial_layouts_and_instance_constraints() {
    let (mut b, mut s) = fixture();
    b.resonator_defaults[0].required_sonata_id = None;
    s.echoes.truncate(3);
    let request = Search {
        cost_limit: 6,
        top: 20,
        exclude: &[s.echoes[0].instance_id],
        include: &[s.echoes[1].instance_id],
        ..Default::default()
    };
    let result = exhaustive(&b, &s, AUGUSTA, &request).unwrap();
    assert_eq!(result.builds.len(), 3);
    assert_eq!(
        result.builds[0].loadout.echo_instance_ids[0],
        Some(s.echoes[1].instance_id)
    );
    let empty = exhaustive(
        &b,
        &s,
        AUGUSTA,
        &Search {
            cost_limit: 0,
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(empty.builds[0].loadout.echo_instance_ids, [None; 5]);
    assert_eq!(
        empty.builds[0].current.as_ref().unwrap().dps_gain_pct,
        Some(0.)
    );
}

#[test]
fn floors_override_defaults_and_missing_records_prevent_infeasible() {
    let (mut b, mut s) = fixture();
    let request = Search {
        energy_regen_floor_pct: Some(110.),
        crit_rate_floor_pct: Some(0.),
        ..Default::default()
    };
    b.resonator_defaults[0].crit_rate_floor_pct = 100.;
    assert_eq!(
        exhaustive(&b, &s, AUGUSTA, &Search::default())
            .unwrap()
            .best(),
        BuildResult::Infeasible {}
    );
    assert!(matches!(
        exhaustive(&b, &s, AUGUSTA, &request).unwrap().best(),
        BuildResult::Found { .. }
    ));
    let missing = s.echoes.remove(2);
    assert_eq!(
        exhaustive(&b, &s, AUGUSTA, &request).unwrap().best(),
        BuildResult::Infeasible {}
    );
    s.unknown_fields.push(UnknownField {
        record: SnapshotRecord::Echo(missing.instance_id),
        path: "level".into(),
        code: ValidationCode::MissingField,
    });
    let result = exhaustive(&b, &s, AUGUSTA, &request).unwrap();
    assert_eq!(result.unknown_fields, s.unknown_fields);
    assert_eq!(result.best(), BuildResult::NothingFoundWithinShortlist {});
}

#[test]
fn teammate_chain_needs_an_unlocked_node_but_no_known_gear() {
    let (mut b, mut s) = fixture();
    b.scenarios[0].resonator_ids.push(1204);
    b.scenarios[0].hits[0].active_buffs.push(ActiveBuff {
        effect_id: "mortefi-finale".into(),
        provider_resonator_id: 1204,
        provider_weapon_rank: None,
        without_inherent_skill: None,
        stacks: 1,
    });
    let search = |s: &SolverSnapshot| exhaustive(&b, s, AUGUSTA, &Search::default()).unwrap();
    let mut teammate = data::fixture().1.resonators.remove(0);
    teammate.resonator_id = 1204;
    teammate.resonance_chain = 0;
    s.resonators.push(teammate);
    let missing = search(&s);
    assert_eq!(missing.missing_teammates, [1204]);
    let mut weapon = data::fixture().1.weapons.remove(0);
    weapon.instance_id = Uuid::from_u128(42);
    weapon.weapon_id = 21_030_084;
    s.weapons.push(weapon);
    let locked = search(&s);
    assert!(locked.missing_teammates.is_empty());
    assert_eq!(locked.builds, missing.builds);
    s.resonators[1].resonance_chain = 6;
    let unlocked = search(&s);
    assert!(unlocked.builds[0].score > locked.builds[0].score);
    s.weapons.pop();
    // Mortefi was not requested, or his Forte is unread. The account still shows the node.
    s.resonators.pop();
    s.unlocks = vec![SolverUnlocks {
        resonator_id: 1204,
        resonance_chain: Some(6),
        inherent_skills: None,
    }];
    let ungeared = search(&s);
    assert_eq!(ungeared.missing_teammates, [1204]);
    assert_eq!(ungeared.builds, unlocked.builds);
}

#[test]
fn weighted_score_is_distinct_from_dps() {
    let (mut b, mut s) = fixture();
    b.resonator_defaults[0].score = DefaultScore::StatWeights {
        weights: [(StatKey::EnergyRegen, 1.)].into(),
    };
    s.weapons[0].owner = EquipmentOwner::Unequipped;
    let result = exhaustive(&b, &s, AUGUSTA, &Search::default()).unwrap();
    let best = &result.builds[0];
    assert!((best.score - 110.).abs() < 1e-8);
    assert_ne!(best.proposed_dps, best.score);
    assert!(best.current.is_none() && best.stat_delta.is_none());
}

#[test]
fn comparison_includes_skill_and_resonator_damage() {
    let (b, s) = fixture();
    let request = Search::default();
    let result = exhaustive(&b, &s, AUGUSTA, &request).unwrap();
    let best = &result.builds[0];
    let weapon = s
        .weapons
        .iter()
        .find(|w| w.instance_id == best.loadout.weapon_instance_id)
        .unwrap();
    let echoes: Vec<_> = best
        .loadout
        .echo_instance_ids
        .iter()
        .flatten()
        .map(|id| s.echoes.iter().find(|e| e.instance_id == *id).unwrap())
        .collect();
    let build = Build::new(&b, &s.resonators[0], weapon, &echoes).unwrap();
    let comparison = compare(&b, &s, &request, build).unwrap();
    assert_eq!(comparison.proposed.score, best.proposed_dps);
    assert_eq!(comparison.proposed.resonators.len(), 1);
    let skill_damage: f64 = comparison.proposed.skills.iter().map(|s| s.damage).sum();
    let resonator_damage: f64 = comparison
        .proposed
        .resonators
        .iter()
        .map(|r| r.damage)
        .sum();
    assert!(skill_damage > 0.);
    assert_eq!(skill_damage, resonator_damage);
    assert!(
        comparison
            .current
            .is_some_and(|current| !current.skills.is_empty())
    );
}

#[test]
fn unknown_ownership_keeps_candidates_but_cannot_supply_a_baseline() {
    let (b, mut s) = fixture();
    s.echoes[0].owner = EquipmentOwner::Unknown;
    let result = exhaustive(&b, &s, AUGUSTA, &Search::default()).unwrap();
    assert!(result.full_search);
    assert_eq!(result.unknown_fields[0].path, "equippedBy");
    assert!(result.builds[0].current.is_none());
    assert!(
        result.builds[0]
            .loadout
            .echo_instance_ids
            .contains(&Some(s.echoes[0].instance_id))
    );
}

#[test]
fn bounded_ranking_matches_all_legal_main_slots_with_six_instances() {
    let (b, mut s) = fixture();
    let mut copy = fixture().1.echoes.remove(4);
    copy.instance_id = Uuid::from_u128(77);
    s.echoes.push(copy);
    let search = |top| {
        exhaustive(
            &b,
            &s,
            AUGUSTA,
            &Search {
                top,
                ..Default::default()
            },
        )
        .unwrap()
    };
    let all = search(1000);
    // Two copies of the same base Echo contribute only one piece to the required set.
    for build in &all.builds {
        let ids = build.loadout.echo_instance_ids;
        assert!(ids.contains(&Some(s.echoes[0].instance_id)));
        assert!(ids.contains(&Some(s.echoes[3].instance_id)));
        assert!(
            ids.contains(&Some(s.echoes[4].instance_id))
                || ids.contains(&Some(s.echoes[5].instance_id))
        );
        assert!(
            ids.iter()
                .flatten()
                .enumerate()
                .all(|(i, id)| !ids[..i].contains(&Some(*id)))
        );
    }
    assert_eq!(search(3).builds, all.builds[..3]);
}

#[test]
fn an_identical_copy_never_replaces_worn_gear() {
    let (b, mut s) = fixture();
    for (echo, slot) in s.echoes.iter_mut().zip([1, 3, 2, 5, 4]) {
        echo.owner = EquipmentOwner::Equipped(AUGUSTA);
        echo.slot = Some(slot);
    }
    // The lowest ID changes the order in which the stats are added.
    let mut copy = fixture().1.echoes.remove(4);
    copy.instance_id = Uuid::nil();
    let worn = [0, 2, 1, 4, 3].map(|i| Some(s.echoes[i].instance_id));
    s.echoes.push(copy);
    let ids = exhaustive(&b, &s, AUGUSTA, &Search::default())
        .unwrap()
        .builds[0]
        .loadout
        .echo_instance_ids;
    assert_eq!(ids, worn);
}

#[test]
fn only_missing_gear_limits_the_search() {
    let (b, mut s) = fixture();
    let item = Uuid::from_u128(9);
    for record in [SnapshotRecord::Resonator(1), SnapshotRecord::Weapon(item)] {
        s.unknown_fields.push(UnknownField {
            record,
            path: "level".into(),
            code: ValidationCode::MissingField,
        });
    }
    let full = |exclude: &[Uuid]| {
        let request = Search {
            exclude,
            ..Default::default()
        };
        exhaustive(&b, &s, AUGUSTA, &request).unwrap().full_search
    };
    assert!(!full(&[]));
    assert!(full(&[item]));
}

#[test]
fn worn_main_stays_main_to_save_a_slot_move() {
    let (mut b, mut s) = fixture();
    let d = &mut b.resonator_defaults[0];
    d.required_sonata_id = None;
    d.energy_regen_floor_pct = 0.;
    d.crit_rate_floor_pct = 0.;
    d.score = DefaultScore::StatWeights {
        weights: [(StatKey::EnergyRegen, 1.)].into(),
    };
    let ids = [Uuid::from_u128(1), Uuid::from_u128(2)];
    let free = copy(&s.echoes[3], 1);
    let mut worn = copy(&s.echoes[4], 2);
    worn.owner = EquipmentOwner::Equipped(AUGUSTA);
    worn.slot = Some(1);
    s.echoes = vec![free, worn];
    let request = Search {
        cost_limit: 2,
        include: &ids,
        ..Default::default()
    };
    let expected = exhaustive(&b, &s, AUGUSTA, &request).unwrap();
    assert_eq!(
        expected.builds[0].loadout.echo_instance_ids[..2],
        [Some(ids[1]), Some(ids[0])]
    );
    let fast = FastSearch::new(&b, &s, AUGUSTA, &request, None)
        .unwrap()
        .finish()
        .unwrap();
    assert_eq!(fast, expected);
}

#[path = "search/fast.rs"]
mod fast;

#[path = "search/value.rs"]
mod value;

#[path = "search/ranking.rs"]
mod ranking;
