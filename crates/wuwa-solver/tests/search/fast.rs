use super::*;
use wuwakit_formulas::{effects::Build, scenario::ScenarioPlan};
use wuwakit_schema::{
    SolverEcho,
    StatKey::*,
    bundle::effects::{Activation, DamageScope, EffectKind, EffectValue},
};
use wuwakit_solver::search::FastSearch;
#[cfg(not(target_arch = "wasm32"))]
use wuwakit_solver::search::parallel;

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

#[test]
fn seeded_rankings_match_the_oracle() {
    let (mut b, mut s) = fixture();
    let mut seed = 10_u64;
    let mut draw = |n| {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
        (seed >> 32) as usize % n
    };
    let templates = std::mem::take(&mut s.echoes);
    for case in 0..200 {
        s.echoes = (0..3 + draw(5))
            .map(|i| {
                let mut item = copy(&templates[draw(5)], i as u128 + 1);
                item.substats = vec![data::roll(
                    [CritRate, EnergyRegen, CritDmg, AtkPct][draw(4)],
                    (6 + draw(5)) as f64,
                )];
                item
            })
            .collect();
        if case % 2 == 0 {
            s.echoes[0].owner = EquipmentOwner::Equipped(AUGUSTA);
            s.echoes[0].slot = Some(1);
        }
        let d = &mut b.resonator_defaults[0];
        d.required_sonata_id = (case % 7 == 0).then_some(20);
        d.score = match case % 5 {
            0 | 1 => DefaultScore::StatWeights {
                weights: [(EnergyRegen, if case % 5 == 0 { 1. } else { -1. })].into(),
            },
            _ => DefaultScore::OwnDps {},
        };
        let request = Search {
            top: 1 + draw(12),
            cost_limit: (4 + draw(9)) as u8,
            include: if case % 4 == 0 {
                &[Uuid::from_u128(2)]
            } else {
                &[]
            },
            exclude: if case % 6 == 0 {
                &[Uuid::from_u128(3)]
            } else {
                &[]
            },
            energy_regen_floor_pct: Some(if case % 3 == 0 { 106. } else { 100. }),
            ..Default::default()
        };
        let expected = exhaustive(&b, &s, AUGUSTA, &request).unwrap();
        s.echoes.reverse();
        let mut run = FastSearch::new(&b, &s, AUGUSTA, &request, None).unwrap();
        while !run.step(1 + draw(17)).unwrap() {}
        assert_eq!(run.cancel().unwrap(), expected, "case {case}");
    }
}

#[test]
fn step_cancel_resume_and_parallel_agree() {
    let (b, mut s) = fixture();
    s.echoes.push(copy(&s.echoes[0], 1));
    let mut other = data::fixture().1.weapons.remove(0);
    other.instance_id = Uuid::from_u128(2);
    s.weapons.push(other);
    let req = Search {
        top: 1000,
        ..Default::default()
    };
    let run = |limit| FastSearch::new(&b, &s, AUGUSTA, &req, limit).unwrap();
    let expected = exhaustive(&b, &s, AUGUSTA, &req).unwrap();
    assert_eq!(run(None).finish().unwrap(), expected);
    let mut stepped = run(None);
    assert!(!stepped.step(0).unwrap());
    assert!(!stepped.step(3).unwrap());
    assert_eq!(stepped.evaluations(), 3);
    assert_eq!(stepped.finish().unwrap(), expected);
    #[cfg(not(target_arch = "wasm32"))]
    assert_eq!(parallel(&b, &s, AUGUSTA, &req, None).unwrap(), expected);
    assert_eq!(
        run(None).cancel().unwrap().best(),
        BuildResult::NothingFoundWithinShortlist {}
    );
    let mut partial = run(None);
    while !partial.step(1).unwrap() {
        if partial.evaluations() == 100 {
            break;
        }
    }
    assert!(matches!(
        partial.cancel().unwrap().best(),
        BuildResult::Found {
            shortlist_truncated: true,
            ..
        }
    ));
    assert_eq!(
        run(Some(2)).finish().unwrap().best(),
        BuildResult::NothingFoundWithinShortlist {}
    );
}

#[test]
fn dominance_counts_free_copies_after_exclusion_and_keeps_ties() {
    let (mut b, mut s) = fixture();
    b.resonator_defaults[0].required_sonata_id = None;
    b.resonator_defaults[0].score = DefaultScore::StatWeights {
        weights: [(EnergyRegen, 1.)].into(),
    };
    let mut template = s.echoes.pop().unwrap();
    template.substats = vec![data::roll(CritRate, 8.1)];
    s.echoes = (1..=6).map(|id| copy(&template, id)).collect();
    s.echoes[5].substats.clear();
    let check = |s: &SolverSnapshot, req: Search, limit, exact| {
        let result = FastSearch::new(&b, s, AUGUSTA, &req, Some(limit))
            .unwrap()
            .finish()
            .unwrap();
        assert_eq!(result.full_search, exact);
        if exact {
            assert_eq!(result, exhaustive(&b, s, AUGUSTA, &req).unwrap());
        }
        result
    };
    check(&s, Search::default(), 5, true);
    check(
        &s,
        Search {
            exclude: &[Uuid::from_u128(1)],
            ..Default::default()
        },
        4,
        false,
    );
    check(
        &s,
        Search {
            top: 2,
            ..Default::default()
        },
        5,
        false,
    );
    let id = s.echoes[5].instance_id;
    let required = check(
        &s,
        Search {
            include: &[id],
            ..Default::default()
        },
        1,
        false,
    );
    assert_eq!(required.builds[0].loadout.echo_instance_ids[0], Some(id));
    s.echoes[5].owner = EquipmentOwner::Equipped(AUGUSTA);
    s.echoes[5].slot = Some(1);
    let worn = check(&s, Search::default(), 6, true);
    assert_eq!(worn.builds[0].loadout.echo_instance_ids[0], Some(id));
    s.echoes.truncate(2);
    assert_eq!(
        check(
            &s,
            Search {
                top: 10,
                ..Default::default()
            },
            2,
            true
        )
        .builds
        .len(),
        5
    );
}

#[test]
fn signed_damage_disables_the_upper_bound() {
    let (mut b, mut s) = fixture();
    b.resonator_defaults[0].required_sonata_id = None;
    b.combat_constants.enemies[0]
        .resistances_pct
        .insert(Element::Electro, 110.);
    let mut template = s.echoes.remove(0);
    template.substats = vec![data::roll(CritRate, 10.5)];
    s.echoes = (1..=6).map(|id| copy(&template, id)).collect();
    s.echoes[5].substats[0].value = 6.3;
    let req = Search {
        crit_rate_floor_pct: Some(23.),
        cost_limit: 4,
        ..Default::default()
    };
    let run = FastSearch::new(&b, &s, AUGUSTA, &req, None).unwrap();
    let expected = exhaustive(&b, &s, AUGUSTA, &req).unwrap();
    assert_eq!(
        expected.builds[0].loadout.echo_instance_ids[0],
        Some(Uuid::from_u128(6))
    );
    assert_eq!(run.finish().unwrap(), expected);
}

#[test]
fn supported_effects_are_monotone_in_each_roll() {
    use EffectKind::*;
    let (mut b, mut s) = fixture();
    let hit_id = 1306001001;
    let amount = EffectValue::Fixed { value: 10. };
    let effects = &mut b.entities.resonators[0].entity.effects;
    let mut effect = effects[1].clone();
    effect.activation = Activation::Always {};
    effect.max_stacks_by_node = None;
    for kind in [
        StatBonus {
            stat: AtkPct,
            amount,
        },
        DamageBonus {
            scope: DamageScope::All {},
            amount_pct: amount,
        },
        MultiplierIncrease {
            hit_ids: vec![hit_id],
            amount_pct: 10.,
        },
        Deepen {
            scope: DamageScope::All {},
            amount_pct: amount,
        },
        DefIgnore {
            scope: DamageScope::All {},
            amount_pct: amount,
        },
        EffectKind::CritDmg {
            hit_ids: vec![hit_id],
            amount_pct: 10.,
        },
        CritOverflow {
            threshold_pct: 25.,
            step_pct: 1.,
            crit_dmg_per_step_pct: 2.,
            cap_pct: 10.,
        },
        ExtraHits {
            hit_id,
            count: 1,
            damage_reduction_pct: 0.,
        },
    ] {
        effect.effect = kind;
        b.entities.resonators[0].entity.effects = vec![effect.clone()];
        let plan = ScenarioPlan::new(&b, AUGUSTA, &b.scenarios[0].id, None).unwrap();
        let score = |echoes: &[SolverEcho]| {
            let slots = std::array::from_fn::<_, 5, _>(|i| &echoes[i]);
            plan.score(&[Build::new(&b, &s.resonators[0], &s.weapons[0], &slots).unwrap()])
                .unwrap()
        };
        s.echoes[0].substats.clear();
        let base = score(&s.echoes);
        for stat in [
            HpFlat,
            HpPct,
            AtkFlat,
            AtkPct,
            DefFlat,
            DefPct,
            CritRate,
            StatKey::CritDmg,
            EnergyRegen,
            BasicDmg,
            HeavyDmg,
            SkillDmg,
            LiberationDmg,
        ] {
            s.echoes[0].substats.push(data::roll(stat, 10.));
            assert!(score(&s.echoes) >= base, "{:?} {stat:?}", effect.effect);
            s.echoes[0].substats.clear();
        }
    }
}

#[test]
#[cfg(not(target_arch = "wasm32"))]
#[ignore = "set WUWA_PROBE_BUNDLE to a local 4.0.8-1 game-data.json and run in release"]
fn bag_probe() {
    use std::time::Instant;
    let path = std::env::var("WUWA_PROBE_BUNDLE").unwrap();
    let b = wuwakit_schema::parse_bundle(&std::fs::read_to_string(path).unwrap()).unwrap();
    let (_, mut s) = fixture();
    let templates = std::mem::take(&mut s.echoes);
    let req = Search::default();
    for size in [500, 3000] {
        for mixed in [false, true] {
            s.echoes = (0..size)
                .map(|i| {
                    // Three runs of dominated copies exercise exact pruning.
                    // The mixed bag interleaves bases and varies the tier per item.
                    let index = if mixed {
                        i % 5
                    } else {
                        [0, 1, 3][i * 3 / size]
                    };
                    let mut e = copy(&templates[index], i as u128 + 1);
                    let tier = if mixed {
                        i % 8
                    } else if (i * 3 % size) < 15 {
                        7
                    } else {
                        0
                    };
                    e.substats = [CritRate, CritDmg, AtkPct, EnergyRegen, HeavyDmg]
                        .map(|key| {
                            let row = b
                                .echo_tables
                                .substats
                                .iter()
                                .find(|r| r.rarity_stars == 5 && r.key == key)
                                .unwrap();
                            data::roll(key, row.values[tier])
                        })
                        .into();
                    e
                })
                .collect();
            let start = Instant::now();
            let result = parallel(&b, &s, AUGUSTA, &req, Some(16)).unwrap();
            let elapsed = start.elapsed();
            assert_eq!(result.full_search, !mixed);
            assert!(result.builds[0].score > 0.);
            eprintln!(
                "{size} mixed={mixed} cap=16 elapsed={elapsed:?} full={} score={}",
                result.full_search, result.builds[0].score
            );
        }
    }
}
