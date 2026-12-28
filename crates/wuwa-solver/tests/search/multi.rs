use super::*;
use std::collections::{BTreeMap, BTreeSet};
use wuwakit_formulas::scenario::ScoreError;
use wuwakit_schema::{ItemKind, Loadout, MultiTeamResult};
use wuwakit_solver::search::multi::{MultiSearch, Squad};

// Give each copy of the kit its own character and physical weapon IDs.
fn copies(b: &mut GameDataBundle, s: &mut SolverSnapshot, count: usize) {
    let source = b.scenarios[0].clone();
    s.resonators.clear();
    s.weapons.clear();
    for i in 0..count {
        let offset = i as u32 * 10000;
        let mut scenario = source.clone();
        scenario.id = format!("team-{i}");
        for hit in &mut scenario.hits {
            hit.resonator_id += offset;
            for buff in &mut hit.active_buffs {
                buff.provider_resonator_id += offset;
            }
        }
        for id in &mut scenario.resonator_ids {
            let original = *id;
            *id += offset;
            if i > 0 {
                let mut kit = b
                    .entities
                    .resonators
                    .iter()
                    .find(|r| r.id == original)
                    .unwrap()
                    .clone();
                kit.id = *id;
                b.entities.resonators.push(kit);
                let mut default = b
                    .resonator_defaults
                    .iter()
                    .find(|r| r.resonator_id == original)
                    .unwrap()
                    .clone();
                default.resonator_id = *id;
                default.scenario_id = scenario.id.clone();
                b.resonator_defaults.push(default);
            }
            let mut template = data::fixture().1;
            let mut state = template.resonators.pop().unwrap();
            state.resonator_id = *id;
            s.resonators.push(state);
            let mut weapon = template.weapons.pop().unwrap();
            weapon.instance_id = Uuid::from_u128((*id).into());
            weapon.owner = EquipmentOwner::Equipped(*id);
            weapon.weapon_id = match original {
                1204 => 21030084,
                1503 => 21050036,
                _ => 21010046,
            };
            s.weapons.push(weapon);
        }
        b.scenarios.push(scenario);
    }
}

fn small(n: usize) -> (GameDataBundle, SolverSnapshot) {
    let (mut b, mut s) = fixture();
    b.resonator_defaults[0].required_sonata_id = None;
    copies(&mut b, &mut s, n);
    (b, s)
}

fn squad(scenario: &str) -> Squad<'_> {
    Squad {
        scenario,
        stage: None,
        weight: 1.,
        overrides: &[],
    }
}

fn replay(snapshot: &SolverSnapshot, result: &MultiTeamResult) {
    let MultiTeamResult::Found { squads, loadouts } = result else {
        panic!("{result:?}")
    };
    let mut owners = BTreeMap::new();
    for (id, owner, slot) in snapshot
        .weapons
        .iter()
        .map(|w| (w.instance_id, &w.owner, None))
        .chain(
            snapshot
                .echoes
                .iter()
                .map(|e| (e.instance_id, &e.owner, e.slot)),
        )
    {
        owners.insert(
            id,
            (
                match owner {
                    EquipmentOwner::Unknown => None,
                    EquipmentOwner::Unequipped => Some(None),
                    EquipmentOwner::Equipped(id) => Some(Some(*id)),
                },
                slot,
            ),
        );
    }
    let mut expected = owners.clone();
    for e in &snapshot.echoes {
        if loadouts
            .iter()
            .any(|l| e.owner == EquipmentOwner::Equipped(l.resonator_id))
        {
            expected.insert(e.instance_id, (Some(None), None));
        }
    }
    let mut used = BTreeSet::new();
    for Loadout {
        resonator_id,
        weapon_instance_id,
        echo_instance_ids,
    } in loadouts
    {
        let owner = Some(Some(*resonator_id));
        // Replay one weapon exchange at a time, independently of the solver's chain walk.
        assert!(used.insert(*weapon_instance_id));
        if let Some(old) = snapshot
            .weapons
            .iter()
            .find(|w| expected[&w.instance_id].0 == owner)
        {
            let donor = expected[weapon_instance_id].0.flatten();
            expected.insert(old.instance_id, (Some(donor), None));
        }
        expected.insert(*weapon_instance_id, (owner, None));
        for (i, id) in echo_instance_ids.iter().enumerate() {
            if let Some(id) = id {
                assert!(used.insert(*id));
                expected.insert(*id, (owner, Some(i as u8 + 1)));
            }
        }
    }
    let mut moved = BTreeSet::new();
    for squad in squads {
        assert!(!squad.search_limits.exhaustive);
        assert_eq!(squad.search_limits.shortlist_size, 64);
        for m in &squad.recommended_swaps {
            assert!(moved.insert(m.instance_id));
            assert_eq!(
                m.item_kind == ItemKind::Weapon,
                snapshot
                    .weapons
                    .iter()
                    .any(|w| w.instance_id == m.instance_id)
            );
            let target = (Some(m.to), m.to_slot);
            assert_ne!(owners[&m.instance_id], target);
            assert_eq!(owners.insert(m.instance_id, target).unwrap().0, m.from);
        }
    }
    assert_eq!(owners, expected);
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
#[ignore = "release probe with WUWA_PROBE_BUNDLE"]
fn squad_probe() {
    for (count, size) in [(2, 600), (2, 3000), (3, 3000)] {
        measure(count, size);
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn measure(count: usize, size: usize) {
    let mut b = probe::bundle();
    let mut s = probe::bag(&b, size * 6, 10);
    s.echoes = s.echoes.into_iter().step_by(6).collect();
    copies(&mut b, &mut s, count);
    let pins: Vec<_> = s.weapons.iter().map(|w| [w.instance_id]).collect();
    let restrictions: Vec<_> = s
        .resonators
        .iter()
        .zip(&pins)
        .map(|(r, pin)| {
            (
                r.resonator_id,
                Search {
                    include: if count == 3 { pin } else { &[] },
                    energy_regen_floor_pct: Some(100.),
                    crit_rate_floor_pct: Some(0.),
                    ..Default::default()
                },
            )
        })
        .collect();
    let squads: Vec<_> = ["team-0", "team-1", "team-2"]
        .into_iter()
        .zip(restrictions.chunks(3))
        .map(|(scenario, overrides)| Squad {
            overrides,
            ..squad(scenario)
        })
        .collect();
    let start = std::time::Instant::now();
    let mut search = MultiSearch::new(&b, &s, &squads).unwrap();
    while !search.step(4096).unwrap() {}
    let evaluations = search.evaluations();
    let result = search.cancel().unwrap();
    let elapsed = start.elapsed();
    replay(&s, &result);
    let MultiTeamResult::Found { squads, loadouts } = result else {
        unreachable!()
    };
    assert_eq!(loadouts.len(), count * 3);
    assert!(squads.iter().all(|d| d.optimal_conflict_free_dps > 0.));
    let total: f64 = squads.iter().map(|d| d.optimal_conflict_free_dps).sum();
    let slots: Vec<_> = loadouts
        .iter()
        .map(|l| l.echo_instance_ids.iter().flatten().count())
        .collect();
    eprintln!(
        "{size} Echoes, {count} teams, {evaluations} steps in {elapsed:?}, {total} DPS, {slots:?}"
    );
    assert!(slots.iter().all(|&n| n == 5));
}
#[test]
fn seeded_weighted_pairs_match_brute_force_and_ignore_input_order() {
    let (b, mut s) = small(2);
    let mut squads = [
        Squad {
            weight: 3.,
            ..squad("team-0")
        },
        squad("team-1"),
    ];
    let mut seed = 42u64;
    let templates = std::mem::take(&mut s.echoes);
    for _ in 0..10 {
        s.echoes = (0..3)
            .map(|id| {
                seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
                copy(&templates[(seed >> 32) as usize % 5], id + 1)
            })
            .collect();
        let all = |id, scenario| {
            exhaustive(
                &b,
                &s,
                id,
                &Search {
                    scenario: Some(scenario),
                    top: 100,
                    ..Default::default()
                },
            )
            .unwrap()
            .builds
        };
        let left = all(AUGUSTA, "team-0");
        let right = all(AUGUSTA + 10000, "team-1");
        let mut oracle = 0_f64;
        for a in &left {
            for z in &right {
                if a.loadout.weapon_instance_id != z.loadout.weapon_instance_id
                    && a.loadout
                        .echo_instance_ids
                        .iter()
                        .flatten()
                        .all(|id| !z.loadout.echo_instance_ids.contains(&Some(*id)))
                {
                    oracle = oracle.max(3. * a.proposed_dps + z.proposed_dps);
                }
            }
        }
        let result = MultiSearch::new(&b, &s, &squads).unwrap().finish().unwrap();
        replay(&s, &result);
        let MultiTeamResult::Found {
            squads: ref diagnostics,
            ..
        } = result
        else {
            unreachable!()
        };
        let total = 3. * diagnostics[0].optimal_conflict_free_dps
            + diagnostics[1].optimal_conflict_free_dps;
        assert!((oracle - total).abs() < 1e-8);
        s.echoes.reverse();
        s.weapons.reverse();
        s.resonators.reverse();
        squads.reverse();
        let mut stepped = MultiSearch::new(&b, &s, &squads).unwrap();
        assert!(!stepped.step(0).unwrap());
        while !stepped.step(7).unwrap() {}
        assert_eq!(result, stepped.cancel().unwrap());
    }
}

#[test]
fn moves_cover_a_swap_cycle_bag_unknown_and_outside_owner() {
    let (b, mut s) = small(3);
    s.echoes[0].owner = EquipmentOwner::Equipped(AUGUSTA);
    s.echoes[0].slot = Some(1);
    s.echoes[1].owner = EquipmentOwner::Equipped(AUGUSTA + 10000);
    s.echoes[1].slot = Some(1);
    s.echoes[2].owner = EquipmentOwner::Equipped(999);
    s.echoes[3].owner = EquipmentOwner::Unknown;
    s.echoes[4].owner = EquipmentOwner::Unequipped;
    let e: Vec<_> = s.echoes.iter().map(|e| e.instance_id).collect();
    let w: Vec<_> = s.weapons.iter().map(|w| w.instance_id).collect();
    let pins = [
        vec![w[1], e[1]],
        vec![w[2], e[0]],
        vec![w[0], e[2], e[3], e[4]],
    ];
    let rules: Vec<_> = s
        .resonators
        .iter()
        .zip(&pins)
        .map(|(r, pin)| {
            [(
                r.resonator_id,
                Search {
                    include: pin,
                    ..Default::default()
                },
            )]
        })
        .collect();
    let squads: Vec<_> = ["team-0", "team-1", "team-2"]
        .into_iter()
        .zip(&rules)
        .map(|(scenario, overrides)| Squad {
            overrides,
            ..squad(scenario)
        })
        .collect();
    let result = MultiSearch::new(&b, &s, &squads).unwrap().finish().unwrap();
    replay(&s, &result);
    let MultiTeamResult::Found { squads, loadouts } = result else {
        unreachable!()
    };
    for (l, pin) in loadouts.iter().zip(pins) {
        assert_eq!(l.weapon_instance_id, pin[0]);
        assert!(
            pin[1..]
                .iter()
                .all(|id| l.echo_instance_ids.contains(&Some(*id)))
        );
    }
    assert!(
        squads
            .iter()
            .all(|d| d.current_dps.is_none() && d.dps_gain_pct.is_none())
    );
    let unknown = squads
        .iter()
        .flat_map(|d| &d.recommended_swaps)
        .find(|m| m.instance_id == e[3])
        .unwrap();
    assert!(serde_json::to_value(unknown).unwrap().get("from").is_none());
}

#[test]
fn errors_cancellation_and_shortlist_failure_are_distinct() {
    let (b, mut s) = small(2);
    assert!(
        matches!(MultiSearch::new(&b,&s,&[squad("team-0"),squad("team-0")]),Err(ScoreError::Invalid(e)) if e.code==ValidationCode::DuplicateResonator && e.message.contains("1306"))
    );
    let teams = [squad("team-0"), squad("team-1")];
    s.echoes.truncate(2);
    let mut search = MultiSearch::new(&b, &s, &teams).unwrap();
    assert!(!search.step(1).unwrap());
    assert_eq!(search.evaluations(), 1);
    assert!(
        matches!(search.cancel().unwrap(),MultiTeamResult::NothingFoundWithinShortlist{search_limits} if !search_limits.exhaustive)
    );
    let mut complete = MultiSearch::new(&b, &s, &teams).unwrap();
    complete.step(usize::MAX).unwrap();
    let mut stopped = MultiSearch::new(&b, &s, &teams).unwrap();
    assert!(!stopped.step(complete.evaluations() as usize - 1).unwrap());
    replay(&s, &stopped.cancel().unwrap());
    s.weapons.pop();
    let result = MultiSearch::new(&b, &s, &teams).unwrap().finish().unwrap();
    assert!(matches!(
        result,
        MultiTeamResult::NothingFoundWithinShortlist { .. }
    ));
    s.weapons.clear();
    assert!(
        matches!(MultiSearch::new(&b,&s,&teams).unwrap().finish().unwrap(),MultiTeamResult::Infeasible{team} if team==[AUGUSTA])
    );
}

#[test]
fn team_scoring_uses_real_provider_gear_and_the_squads_stage() {
    use wuwakit_schema::bundle::effects::{EffectSource, EffectTarget};
    let (mut b, mut s) = small(3);
    s.echoes.truncate(1);
    let provider = AUGUSTA + 20000;
    let team = b.scenarios.iter_mut().find(|t| t.id == "team-0").unwrap();
    team.resonator_ids.push(provider);
    team.hits[0].active_buffs.push(ActiveBuff {
        effect_id: "provider".into(),
        provider_resonator_id: provider,
        provider_weapon_rank: None,
        without_inherent_skill: None,
        stacks: 1,
    });
    let mut effect = b.entities.resonators[0].entity.effects[1].clone();
    effect.id = "provider".into();
    effect.source = EffectSource::MainSlot {};
    effect.target = EffectTarget::Team;
    effect.max_stacks_by_node = None;
    effect.activation = Activation::Conditional {
        condition: "cast".into(),
        default_stacks: 0,
    };
    effect.effect = EffectKind::StatBonus {
        stat: AtkPct,
        amount: EffectValue::Fixed { value: 100. },
    };
    b.entities.echoes[0].entity.effects.push(effect);
    let mut stage = b.combat_constants.enemies[0].clone();
    stage.resistances_pct.insert(Element::Electro, 50.);
    let pin = [s.echoes[0].instance_id];
    let rules = [(
        provider,
        Search {
            include: &pin,
            ..Default::default()
        },
    )];
    let teams = [
        Squad {
            overrides: &rules,
            ..squad("team-0")
        },
        Squad {
            stage: Some(&stage),
            ..squad("team-1")
        },
    ];
    let result = MultiSearch::new(&b, &s, &teams).unwrap().finish().unwrap();
    replay(&s, &result);
    let MultiTeamResult::Found { squads, .. } = result else {
        unreachable!()
    };
    assert!(!squads[0].stage_buffs_not_calculated);
    assert!(squads[1].stage_buffs_not_calculated);
    let before = squads[0].current_dps.unwrap();
    assert!(squads[0].optimal_conflict_free_dps > before);
    assert!(squads[0].dps_gain_pct.unwrap() > 0.);
    assert!(squads[1].current_dps.unwrap() < before);
    assert_eq!(squads[1].dps_gain_pct, Some(0.));
}

#[test]
fn excluded_worn_gear_returns_to_the_bag_with_a_signed_loss() {
    let (b, mut s) = small(2);
    s.echoes.truncate(1);
    s.echoes[0].owner = EquipmentOwner::Equipped(AUGUSTA);
    s.echoes[0].slot = Some(1);
    let exclude = [s.echoes[0].instance_id];
    let rules = [(
        AUGUSTA,
        Search {
            exclude: &exclude,
            ..Default::default()
        },
    )];
    let second = [(
        AUGUSTA + 10000,
        Search {
            cost_limit: 0,
            ..Default::default()
        },
    )];
    let teams = [
        Squad {
            overrides: &rules,
            ..squad("team-0")
        },
        Squad {
            overrides: &second,
            ..squad("team-1")
        },
    ];
    let result = MultiSearch::new(&b, &s, &teams).unwrap().finish().unwrap();
    replay(&s, &result);
    let MultiTeamResult::Found { squads, .. } = result else {
        unreachable!()
    };
    assert!(squads[0].dps_gain_pct.unwrap() < 0.);
    assert_eq!(squads[0].recommended_swaps[0].to, None);
}

#[test]
fn equal_team_damage_goes_to_the_better_support_build() {
    let (mut b, mut s) = small(3);
    let support = AUGUSTA + 20000;
    b.scenarios
        .iter_mut()
        .find(|t| t.id == "team-0")
        .unwrap()
        .resonator_ids
        .push(support);
    b.resonator_defaults
        .iter_mut()
        .find(|d| d.resonator_id == support)
        .unwrap()
        .score = DefaultScore::StatWeights {
        weights: [(HpFlat, 1.)].into(),
    };
    s.echoes.drain(..3);
    s.echoes[0].substats = vec![data::roll(HpFlat, 100.)];
    s.echoes[1].substats.clear();
    let rules = [
        (
            AUGUSTA,
            Search {
                cost_limit: 0,
                ..Default::default()
            },
        ),
        (
            support,
            Search {
                cost_limit: 1,
                ..Default::default()
            },
        ),
    ];
    let second = [(
        AUGUSTA + 10000,
        Search {
            cost_limit: 0,
            ..Default::default()
        },
    )];
    let teams = [
        Squad {
            overrides: &rules,
            ..squad("team-0")
        },
        Squad {
            overrides: &second,
            ..squad("team-1")
        },
    ];
    let result = MultiSearch::new(&b, &s, &teams).unwrap().finish().unwrap();
    replay(&s, &result);
    let MultiTeamResult::Found { loadouts, .. } = result else {
        unreachable!()
    };
    let selected = loadouts.iter().find(|l| l.resonator_id == support).unwrap();
    assert_eq!(selected.echo_instance_ids[0], Some(s.echoes[0].instance_id));
}

#[test]
fn conflicting_shortlists_still_use_the_free_echoes() {
    let (b, mut s) = small(2);
    s.echoes = (1..=10)
        .map(|i| {
            let mut item = copy(&s.echoes[3], i);
            item.substats = vec![data::roll(AtkFlat, if i <= 5 { 60. } else { 30. })];
            item
        })
        .collect();
    let result = MultiSearch::new(&b, &s, &[squad("team-0"), squad("team-1")])
        .unwrap()
        .finish()
        .unwrap();
    replay(&s, &result);
    let MultiTeamResult::Found { loadouts, .. } = result else {
        unreachable!()
    };
    assert!(
        loadouts
            .iter()
            .all(|l| l.echo_instance_ids.iter().all(Option::is_some))
    );
}

#[test]
fn damage_dealers_of_all_teams_choose_before_supports() {
    let (mut b, mut s) = small(4);
    for i in 0..2 {
        let support = AUGUSTA + 10000 * (i + 2);
        b.scenarios
            .iter_mut()
            .find(|t| t.id == format!("team-{i}"))
            .unwrap()
            .resonator_ids
            .push(support);
        b.resonator_defaults
            .iter_mut()
            .find(|d| d.resonator_id == support)
            .unwrap()
            .score = DefaultScore::StatWeights {
            weights: [(AtkFlat, 1.)].into(),
        };
    }
    s.echoes = (1..=20)
        .map(|i| {
            let mut item = copy(&s.echoes[3], i);
            item.substats = vec![data::roll(AtkFlat, if i <= 10 { 60. } else { 30. })];
            item
        })
        .collect();
    let result = MultiSearch::new(&b, &s, &[squad("team-0"), squad("team-1")])
        .unwrap()
        .finish()
        .unwrap();
    replay(&s, &result);
    let MultiTeamResult::Found { loadouts, .. } = result else {
        unreachable!()
    };
    for l in loadouts {
        let dealer = l.resonator_id < AUGUSTA + 20000;
        for id in l.echo_instance_ids {
            assert_eq!(id.unwrap().as_u128() <= 10, dealer);
        }
    }
}

#[test]
fn legal_current_assignment_survives_greedy_conflicts() {
    let (mut b, mut s) = small(3);
    let teams = [squad("team-0"), squad("team-1"), squad("team-2")];
    let mut seed = 42u64;
    for case in 0..52 {
        let floor = if case == 0 { 60. } else { 0. };
        for d in &mut b.resonator_defaults {
            d.crit_rate_floor_pct = floor;
        }
        s.echoes = (0..6)
            .map(|i| {
                let mut item = copy(&s.echoes[0], i as u128 + 1);
                item.owner = EquipmentOwner::Equipped(s.resonators[i / 2].resonator_id);
                item.slot = Some((i % 2 + 1) as u8);
                item.main_stat = data::roll(CritRate, 22.);
                seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
                if case >= 2 {
                    item.substats = vec![data::roll(
                        AtkFlat,
                        [30., 40., 50., 60.][(seed >> 32) as usize % 4],
                    )];
                }
                item
            })
            .collect();
        // An unknown secondary slot leaves the current build known.
        for slot in [Some(2), None] {
            s.echoes[1].slot = slot;
            let result = MultiSearch::new(&b, &s, &teams).unwrap().finish().unwrap();
            replay(&s, &result);
            let MultiTeamResult::Found { squads, .. } = result else {
                unreachable!()
            };
            let old: f64 = squads.iter().map(|d| d.current_dps.unwrap()).sum();
            let new: f64 = squads.iter().map(|d| d.optimal_conflict_free_dps).sum();
            assert!(new >= old, "{case} {slot:?}: {new} < {old}");
        }
    }
}

#[test]
fn planned_sonatas_survive_a_full_initial_pool() {
    let (mut b, mut s) = small(2);
    let team = b.scenarios.iter_mut().find(|t| t.id == "team-0").unwrap();
    team.hits[0].active_buffs.push(ActiveBuff {
        effect_id: "sonata-203-atk_pct".into(),
        provider_resonator_id: AUGUSTA,
        provider_weapon_rank: None,
        without_inherent_skill: None,
        stacks: 5,
    });
    for i in 0..12 {
        let index = i % 5;
        let mut item = copy(&s.echoes[index], i as u128 + 1);
        item.sonata_id = 7;
        item.echo_id = b.entities.echoes[[2, 11, 12, 13, 14][index]].id;
        item.substats.push(data::roll(AtkPct, 6.4));
        s.echoes.push(item);
    }
    let req = Search {
        scenario: Some("team-0"),
        ..Default::default()
    };
    let best = FastSearch::new(&b, &s, AUGUSTA, &req, Some(12))
        .unwrap()
        .finish()
        .unwrap();
    let rules = [(
        AUGUSTA + 10000,
        Search {
            cost_limit: 0,
            ..Default::default()
        },
    )];
    let teams = [
        squad("team-0"),
        Squad {
            overrides: &rules,
            ..squad("team-1")
        },
    ];
    let result = MultiSearch::new(&b, &s, &teams).unwrap().finish().unwrap();
    let MultiTeamResult::Found { squads, .. } = result else {
        panic!("{result:?}")
    };
    assert!(
        (squads[0].optimal_conflict_free_dps - best.builds[0].proposed_dps).abs() < 1e-8,
        "{} vs {}",
        squads[0].optimal_conflict_free_dps,
        best.builds[0].proposed_dps
    );
}

#[test]
fn main_slot_swap_preserves_other_slots_and_resolves_unknown_slots() {
    let (b, mut s) = small(2);
    s.echoes.truncate(4);
    for (item, slot) in s.echoes.iter_mut().zip([Some(2), Some(1), Some(5), None]) {
        item.owner = EquipmentOwner::Equipped(AUGUSTA);
        item.slot = slot;
    }
    let rules = [(
        AUGUSTA + 10000,
        Search {
            cost_limit: 0,
            ..Default::default()
        },
    )];
    let teams = [
        squad("team-0"),
        Squad {
            overrides: &rules,
            ..squad("team-1")
        },
    ];
    let result = MultiSearch::new(&b, &s, &teams).unwrap().finish().unwrap();
    let MultiTeamResult::Found {
        ref squads,
        ref loadouts,
    } = result
    else {
        panic!("{result:?}")
    };
    assert_eq!(
        loadouts[0].echo_instance_ids[0],
        Some(s.echoes[0].instance_id)
    );
    assert_eq!(squads[0].recommended_swaps.len(), 3);
    replay(&s, &result);
}

#[test]
fn weapon_chain_returns_the_free_weapon_to_the_outside_owner() {
    let (b, mut s) = small(3);
    s.echoes.clear();
    let pins = [[s.weapons[1].instance_id], [s.weapons[2].instance_id]];
    let a = [(
        AUGUSTA,
        Search {
            include: &pins[0],
            ..Default::default()
        },
    )];
    let z = [(
        AUGUSTA + 10000,
        Search {
            include: &pins[1],
            ..Default::default()
        },
    )];
    let teams = [
        Squad {
            overrides: &a,
            ..squad("team-0")
        },
        Squad {
            overrides: &z,
            ..squad("team-1")
        },
    ];
    for donor in [
        EquipmentOwner::Equipped(AUGUSTA + 20000),
        EquipmentOwner::Unequipped,
        EquipmentOwner::Unknown,
    ] {
        s.weapons[2].owner = donor;
        let result = MultiSearch::new(&b, &s, &teams).unwrap().finish().unwrap();
        replay(&s, &result);
    }
}

#[path = "multi/branch.rs"]
mod branch;

#[path = "multi/bottlenecks.rs"]
mod bottlenecks;
