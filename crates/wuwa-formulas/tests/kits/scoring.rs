use super::*;
use wuwakit_formulas::scenario::{ScenarioPlan, ScoreError};
use wuwakit_schema::bundle::{
    entities::{DamageCategory, Forte, HitKind, ScalingStat},
    resonator_defaults::DefaultScore,
};

fn setup(id: u32) -> (GameDataBundle, SolverSnapshot) {
    let (mut b, s) = fixture(id);
    b.combat_constants.enemies = vec![enemy()];
    b.scenarios = vec![Scenario {
        id: "rotation".into(),
        resonator_ids: vec![1306, 1204, 1503],
        enemy_id: "training".into(),
        hits: vec![entry(1306, 1306001001, 1306, &[])],
        duration_seconds: 10.,
    }];
    let d = &mut b.resonator_defaults[0];
    d.resonator_id = id;
    d.scenario_id = "rotation".into();
    d.score = DefaultScore::OwnDps {};
    (b, s)
}

#[test]
fn three_hits_and_stage_resistance() {
    let (mut b, mut s) = setup(1306);
    s.resonators[0].minor_nodes = [false; 8];
    s.echoes.clear();
    let r = b
        .entities
        .resonators
        .iter_mut()
        .find(|r| r.id == 1306)
        .unwrap();
    r.entity.effects.clear();
    let base = r
        .levels
        .iter_mut()
        .find(|l| l.level == 90 && l.ascension == 6)
        .unwrap();
    base.base_atk_points = 400.;
    base.crit_rate_pct = 50.;
    base.crit_dmg_pct = 200.;
    let w = b
        .entities
        .weapons
        .iter_mut()
        .find(|w| w.id == s.weapons[0].weapon_id)
        .unwrap();
    w.entity.effects.clear();
    for level in &mut w.levels {
        level.base_atk_points = 600.;
        level.secondary_stat = roll(EnergyRegen, 10.);
    }
    let h = &mut r.hits[0];
    h.kind = HitKind::Damage {
        category: DamageCategory::Skill,
        element: Element::Electro,
    };
    h.forte = Some(Forte::Skill);
    h.scaling_stat = ScalingStat::Atk;
    for l in &mut h.levels {
        l.multiplier_pct = 100.;
        l.flat_points = 0.;
    }
    let mut second = h.clone();
    second.id += 1;
    for l in &mut second.levels {
        l.multiplier_pct = 200.;
    }
    let mut first = entry(1306, h.id, 1306, &[]);
    first.count = 2;
    b.scenarios[0].hits = vec![first, entry(1306, second.id, 1306, &[])];
    r.hits = vec![h.clone(), second];
    let e = &mut b.combat_constants.enemies[0];
    e.level = 91;
    e.resistances_pct.insert(Element::Electro, 0.);
    let builds = [build(&b, &s)];
    let plan = ScenarioPlan::new(&b, 1306, "rotation", None).unwrap();
    let result = plan.evaluate(&builds).unwrap();
    // ATK 1000, DEF factor 1520/(1520+1520), expected crit factor 1.5.
    // 750 + 750 + 1500 = 3000 over 10 seconds.
    assert_eq!(result.hits[0].expected, 750.);
    assert_eq!(result.hits[0].count, 2);
    assert_eq!(result.hits[1].expected, 1500.);
    assert_eq!(result.skills[0].damage, 3000.);
    assert_eq!(result.resonators[0].damage, 3000.);
    assert_eq!(result.team_dps, 300.);
    assert_eq!(result.score, 300.);
    assert_eq!(plan.score(&builds).unwrap(), result.score);
    assert!(result.used_default_enemy_base_def);
    assert!(!result.stage_buffs_not_calculated);
    let mut stage = enemy();
    stage.level = 91;
    stage.resistances_pct.insert(Element::Electro, 25.);
    let changed = ScenarioPlan::new(&b, 1306, "rotation", Some(&stage))
        .unwrap()
        .evaluate(&builds)
        .unwrap();
    // 300 * (1 - 0.25) = 225.
    assert_eq!(changed.team_dps, 225.);
    assert!(changed.stage_buffs_not_calculated);
    stage.enemy_base_def = Some(1600.);
    let harder = ScenarioPlan::new(&b, 1306, "rotation", Some(&stage)).unwrap();
    // DEF factor 1520/(1520+3040) = 1/3 instead of 1/2.
    close(harder.score(&builds).unwrap(), 150.);
}

#[test]
fn weights_rank_verina_but_only_damage_adds_to_team_dps() {
    let (mut b, mut s) = setup(1503);
    b.resonator_defaults[0].score = DefaultScore::StatWeights {
        weights: [(HealingBonus, 2.), (AtkFlat, 0.5)].into(),
    };
    b.scenarios[0].hits.push(entry(1503, 1503608014, 1503, &[]));
    s.echoes[0].substats = vec![roll(AtkFlat, 40.)];
    let (_, a) = fixture(1306);
    let builds = [build(&b, &s), build(&b, &a)];
    let plan = ScenarioPlan::new(&b, 1503, "rotation", None).unwrap();
    let result = plan.evaluate(&builds).unwrap();
    // Two 337 bases, 12% nodes + two 18% mains, 350 fixed + 40 flat.
    // 12% healing from nodes and 10% from Rejuvenating Glow.
    close(result.score, (674. * 1.48 + 390.) * 0.5 + 22. * 2.);
    assert_eq!(result.missing_builds, [1204]);
    assert!(result.resonators.iter().all(|r| r.damage > 0.));
    close(
        result.team_dps,
        (result.resonators[0].damage + result.resonators[1].damage) / 10.,
    );
    close(plan.score(&builds).unwrap(), result.score);
}

#[test]
fn marcato_belongs_to_mortefi_even_without_augustas_build() {
    let (mut b, s) = setup(1204);
    b.scenarios[0].hits = vec![entry(1306, 1306001001, 1204, &[("mortefi-rhapsody", 2)])];
    let plan = ScenarioPlan::new(&b, 1204, "rotation", None).unwrap();
    let (_, a) = fixture(1306);
    let builds = [build(&b, &s), build(&b, &a)];
    let full = plan.evaluate(&builds).unwrap();
    let alone = plan.evaluate(&builds[..1]).unwrap();
    assert_eq!(alone.hits[0].resonator_id, 1204);
    assert_eq!(alone.hits[0].count, 2);
    assert!(alone.score > 0.);
    close(alone.score, full.score);
    close(alone.team_dps, full.score);
    assert!(full.team_dps > full.score);
}

#[test]
fn unsupported_and_invalid_are_distinct() {
    let (mut b, _) = setup(1306);
    b.resonator_defaults.truncate(1);
    assert!(matches!(
        ScenarioPlan::new(&b, 1204, "rotation", None),
        Err(ScoreError::Unsupported(UnsupportedResonator(1204)))
    ));
    assert!(matches!(
        ScenarioPlan::new(&b, 1306, "missing", None),
        Err(ScoreError::Invalid(_))
    ));
    b.scenarios[0].hits[0].hit = HitReference::Resonator { hit_id: 0 };
    assert!(matches!(
        ScenarioPlan::new(&b, 1306, "rotation", None),
        Err(ScoreError::Invalid(_))
    ));
}

#[test]
fn listed_weapon_buff_is_independent_of_teammate_gear() {
    let (mut b, a) = setup(1306);
    let (_, m) = fixture(1204);
    let builds = [build(&b, &a), build(&b, &m)];
    let base = ScenarioPlan::new(&b, 1306, "rotation", None)
        .unwrap()
        .score(&builds)
        .unwrap();
    let mut buffed = entry(
        1306,
        1306001001,
        1204,
        &[("weapon-21030015-atk_pct", 1), ("mortefi-rhapsody", 1)],
    );
    buffed.active_buffs[0].provider_weapon_rank = Some(1);
    b.scenarios[0].hits = vec![buffed];
    let builds = [build(&b, &a), build(&b, &m)];
    let plan = ScenarioPlan::new(&b, 1306, "rotation", None).unwrap();
    let full = plan.evaluate(&builds).unwrap();
    let solo = plan.evaluate(&builds[..1]).unwrap();
    assert!(full.score > base);
    close(full.score, solo.score);
    assert_eq!(full.hits[0].resonator_id, 1306);
    assert_eq!(full.hits[1].resonator_id, 1204);
    assert!(
        solo.skipped_effects
            .iter()
            .any(|e| e.effect_id == "mortefi-rhapsody" && e.reason == Skip::MissingProviderBuild)
    );
}

#[test]
fn echo_entries_count_only_for_their_echo() {
    let (mut b, mut s) = setup(1204);
    let mut spin = entry(1204, 0, 1306, &[]);
    spin.count = 9;
    spin.hit = HitReference::MainEcho {
        echo_id: s.echoes[0].echo_id,
        index: 0,
    };
    b.scenarios[0].hits = vec![entry(1204, 1204020010, 1306, &[]), spin];
    let resistances = &mut b.combat_constants.enemies[0].resistances_pct;
    for e in [Element::Havoc, Element::Glacio, Element::Aero] {
        resistances.insert(e, 10.);
    }
    let own = build(&b, &s);
    let plan = ScenarioPlan::new(&b, 1204, "rotation", None).unwrap();
    let result = plan.evaluate(&[own]).unwrap();
    assert_eq!(result.hits[1].count, 9);
    assert!(result.skipped_echo_entries.is_empty());
    s.echoes.swap(0, 1);
    let other = plan.evaluate(&[build(&b, &s)]).unwrap();
    s.echoes.clear();
    let none = plan.evaluate(&[build(&b, &s)]).unwrap();
    for r in [other, none] {
        assert_eq!(r.hits.len(), 1);
        assert!(r.score > 0.);
        assert_eq!(r.skipped_echo_entries, [1]);
    }
}

#[test]
fn teammate_chain_buffs_need_the_unlocked_node() {
    let (mut b, a) = setup(1306);
    let (_, mut m) = fixture(1204);
    b.scenarios[0].hits = vec![entry(1306, 1306001001, 1204, &[("mortefi-finale", 1)])];
    let plan = ScenarioPlan::new(&b, 1306, "rotation", None).unwrap();
    let solo = plan.score(&[build(&b, &a)]).unwrap();
    m.resonators[0].resonance_chain = 5;
    close(plan.score(&[build(&b, &a), build(&b, &m)]).unwrap(), solo);
    m.resonators[0].resonance_chain = 6;
    assert!(plan.score(&[build(&b, &a), build(&b, &m)]).unwrap() > solo);
}

#[test]
fn a_skipped_echo_cast_triggers_nothing() {
    let (mut b, mut s) = setup(1204);
    let mut spin = entry(1204, 0, 1204, &[("mortefi-rhapsody", 2)]);
    spin.hit = HitReference::MainEcho {
        echo_id: s.echoes[0].echo_id,
        index: 0,
    };
    b.scenarios[0].hits = vec![spin];
    s.echoes.clear();
    let plan = ScenarioPlan::new(&b, 1204, "rotation", None).unwrap();
    let result = plan.evaluate(&[build(&b, &s)]).unwrap();
    assert_eq!(result.score, 0.);
    assert_eq!(result.skipped_echo_entries, [0]);
}
