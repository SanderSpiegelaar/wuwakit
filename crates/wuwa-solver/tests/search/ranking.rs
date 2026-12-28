use super::*;
use wuwakit_schema::{
    MaterialBalance,
    bundle::{
        entities::Forte,
        upgrade_costs::{ExpItem, ExpKind, SynthesisRecipe, UpgradeCost, UpgradeTarget},
        yields::MaterialYield,
    },
};
use wuwakit_solver::{
    search::multi::Squad,
    waveplate::{
        Cost,
        ranking::{Plan, plan},
    },
};

fn item(item_id: u32, quantity: u64) -> MaterialBalance {
    MaterialBalance { item_id, quantity }
}
fn forte(forte: Forte, to_level: u8) -> UpgradeTarget {
    UpgradeTarget::Forte {
        resonator_id: AUGUSTA,
        forte,
        to_level,
    }
}
fn step(target: UpgradeTarget, materials: Vec<MaterialBalance>) -> UpgradeCost {
    UpgradeCost {
        target,
        materials,
        exp: 0,
        shell_credits: 0,
    }
}
fn run(b: &GameDataBundle, s: &SolverSnapshot, balances: &[MaterialBalance], daily: u32) -> Plan {
    plan(
        b,
        s,
        &[Squad {
            scenario: &b.scenarios[0].id,
            stage: None,
            weight: 1.,
            overrides: &[],
        }],
        balances,
        daily,
        7,
    )
    .unwrap()
}

#[test]
fn seven_days_carry_shared_drops_and_fractional_stock() {
    let (mut b, s) = fixture();
    let a = forte(Forte::Normal, 2);
    let z = UpgradeTarget::MinorNode {
        resonator_id: AUGUSTA,
        node_index: 4,
    };
    b.upgrade_costs.steps = vec![
        step(a, vec![item(7, 28)]),
        step(z, vec![item(7, 29), item(2, 3700)]),
    ];
    b.upgrade_costs.synthesis.clear();
    b.yields[0].drops.push(MaterialYield {
        item_id: 2,
        expected_quantity_per_run: 100.,
        source: "fixture".into(),
    });
    // 40 WP buys 1.5 gems and 100 credits. A takes 19 runs, leaving 0.5 gem
    // and 1900 credits. Z takes 19 more (28.5 gems, 1900 credits).
    // Day         1   2   3   4   5   6   7
    // A runs      6   6   6   1   0   0   0
    // Z runs      0   0   0   5   6   6   2
    let result = run(&b, &s, &[], 240);
    assert_eq!(
        result
            .ranking
            .iter()
            .map(|r| (r.action, r.remaining_waveplates))
            .collect::<Vec<_>>(),
        [(a, 760), (z, 1480)]
    );
    assert!(result.ranking[0].dps_gain_per60_wp > result.ranking[1].dps_gain_per60_wp);
    assert_eq!(
        result.ranking[0].dps_gain_per60_wp,
        result.upgrades.ranked[0].gain_pct.unwrap() * 60. / 760.
    );
    assert_eq!(result.unassigned[&1], 0);
    assert_eq!(result.unassigned[&7], 160);
    let mut days = [(0, 0); 7];
    for (row, farm) in result.budget.schedule.iter().zip(&result.activities) {
        let day = &mut days[row.day as usize - 1];
        assert_eq!(row.waveplates, farm.runs[&8] * 40);
        if row.action == a {
            day.0 += farm.runs[&8]
        } else {
            assert_eq!(row.action, z);
            day.1 += farm.runs[&8]
        }
        assert!((day.0 + day.1) * 40 <= 240);
    }
    assert_eq!(
        days,
        [(6, 0), (6, 0), (6, 0), (1, 5), (0, 6), (0, 6), (0, 2)]
    );
    assert!(run(&b, &s, &[], 39).budget.schedule.is_empty());
    b.upgrade_costs.steps.reverse();
    b.yields[0].drops.reverse();
    assert_eq!(result, run(&b, &s, &[], 240));
}

#[test]
fn ties_free_missing_yields_and_zero_dps() {
    let (mut b, s) = fixture();
    b.entities.items = data::fixture().0.entities.items;
    b.upgrade_costs.steps = vec![
        step(forte(Forte::Intro, 2), vec![item(7, 1)]),
        step(forte(Forte::Skill, 2), vec![item(7, 1)]),
        step(forte(Forte::Normal, 2), vec![item(6, 1)]),
        step(forte(Forte::Liberation, 2), vec![item(999, 1)]),
    ];
    let p = run(&b, &s, &[], 240);
    assert_eq!(p.ranking.len(), 2);
    assert_eq!(p.ranking[0].action, forte(Forte::Skill, 2));
    assert!(
        p.ranking
            .iter()
            .all(|r| r.deterministic && r.dps_gain_per60_wp == 0.)
    );
    assert_eq!(p.upgrades.free[0].estimate.also_needed, [item(6, 1)]);
    assert_eq!(
        p.upgrades.unranked[0].estimate.cost,
        Cost::NotRankable {
            missing_yields: vec![item(999, 1)],
            missing_exp: None
        }
    );
    b.upgrade_costs.steps.reverse();
    assert_eq!(p, run(&b, &s, &[], 240));
    b.scenarios[0].hits.clear();
    let zero = run(&b, &s, &[], 240);
    assert_eq!(zero.upgrades.current_dps, 0.);
    assert_eq!(zero.upgrades.unranked.len(), 3);
    assert!(zero.upgrades.unranked.iter().all(|u| u.gain_pct.is_none()));
    assert!(zero.ranking.is_empty() && zero.budget.schedule.is_empty());
    b.upgrade_costs.steps.clear();
    let empty = run(&b, &s, &[], 240);
    assert!(empty.ranking.is_empty() && empty.budget.schedule.is_empty());
}

#[test]
fn synthesis_reserves_the_lower_bill_and_spends_once() {
    let (mut b, s) = fixture();
    b.upgrade_costs.synthesis = vec![SynthesisRecipe {
        input_item_id: 7,
        output_item_id: 9,
        input_count_per_output: 3,
    }];
    b.yields[0].drops.push(MaterialYield {
        item_id: 9,
        expected_quantity_per_run: 0.1,
        source: "fixture".into(),
    });
    b.upgrade_costs.steps = vec![
        step(forte(Forte::Normal, 2), vec![item(7, 1), item(9, 1)]),
        step(
            UpgradeTarget::MinorNode {
                resonator_id: AUGUSTA,
                node_index: 4,
            },
            vec![item(7, 2)],
        ),
    ];
    let p = run(&b, &s, &[], 240);
    // Three runs yield 4.5 lower items. Spend four, then one run pays the last two.
    assert_eq!(
        p.budget
            .schedule
            .iter()
            .map(|r| r.waveplates)
            .collect::<Vec<_>>(),
        [120, 40]
    );
}

#[test]
fn levels_ascension_and_forte_require_the_previous_step() {
    let (mut b, mut s) = fixture();
    let r = &mut s.resonators[0];
    r.level = 80;
    r.ascension = 5;
    r.forte.normal = 8;
    let levels = &mut b
        .entities
        .resonators
        .iter_mut()
        .find(|r| r.id == AUGUSTA)
        .unwrap()
        .levels;
    let mut row = levels[0].clone();
    for (level, ascension) in [(80, 5), (80, 6), (81, 6)] {
        row.level = level;
        row.base_atk_points = f64::from(level) * 5.;
        row.ascension = ascension;
        levels.push(row.clone());
    }
    let weapon_id = s.weapons[0].weapon_id;
    s.weapons[0].level = 80;
    s.weapons[0].ascension = 5;
    let levels = &mut b
        .entities
        .weapons
        .iter_mut()
        .find(|w| w.id == weapon_id)
        .unwrap()
        .levels;
    let mut row = levels[0].clone();
    row.level = 80;
    for ascension in [5, 6] {
        row.ascension = ascension;
        row.base_atk_points = 100. * f64::from(ascension);
        levels.push(row.clone());
    }
    let level = UpgradeTarget::ResonatorLevel {
        resonator_id: AUGUSTA,
        to_level: 81,
    };
    let asc = UpgradeTarget::WeaponAscension {
        weapon_id,
        to_ascension: 6,
    };
    b.upgrade_costs.steps = [
        level,
        asc,
        forte(Forte::Normal, 9),
        forte(Forte::Normal, 10),
    ]
    .map(|t| step(t, vec![item(7, 1)]))
    .into();
    let p = run(&b, &s, &[], 240);
    assert_eq!(p.upgrades.blocked.len(), 3);
    assert_eq!(p.ranking[0].action, asc);
    assert!(p.ranking[0].dps_gain_per60_wp > 0.);
    s.resonators[0].ascension = 6;
    let p = run(&b, &s, &[], 240);
    assert_eq!(p.upgrades.blocked, [(AUGUSTA, forte(Forte::Normal, 10))]);
    assert!(
        p.ranking
            .iter()
            .any(|r| r.action == level && r.dps_gain_per60_wp > 0.)
    );
}

#[test]
#[ignore = "set WUWA_PROBE_BUNDLE to a local 4.0.8-4 bundle"]
fn real_forgery_plan() {
    let b = wuwakit_schema::parse_bundle(
        &std::fs::read_to_string(std::env::var("WUWA_PROBE_BUNDLE").unwrap()).unwrap(),
    )
    .unwrap();
    let (_, mut s) = fixture();
    s.echoes.clear();
    for (id, weapon) in [(1204, 21030084), (1503, 21050036)] {
        let mut template = data::fixture().1;
        let mut r = template.resonators.pop().unwrap();
        r.resonator_id = id;
        s.resonators.push(r);
        let mut w = template.weapons.pop().unwrap();
        w.weapon_id = weapon;
        w.owner = EquipmentOwner::Equipped(id);
        w.instance_id = Uuid::from_u128(id.into());
        s.weapons.push(w);
    }
    let squads = [Squad {
        scenario: &b.scenarios[0].id,
        stage: None,
        weight: 1.,
        overrides: &[],
    }];
    for days in [7, 30] {
        let start = std::time::Instant::now();
        let p = plan(&b, &s, &squads, &[], 240, days).unwrap();
        let elapsed = start.elapsed();
        assert!(
            p.upgrades.current_dps > 0. && !p.ranking.is_empty() && !p.upgrades.unranked.is_empty()
        );
        let mut daily = vec![0; days as usize];
        for row in &p.budget.schedule {
            daily[row.day as usize - 1] += row.waveplates;
        }
        let total: u32 = daily.iter().sum();
        assert!(total > 360 && daily.iter().all(|&spent| spent <= 240));
        eprintln!("{days} days in {elapsed:?}, {total} WP, {daily:?}");
    }
}

#[test]
fn one_sample_of_claims_and_combined_credit_drops() {
    let (mut b, s) = fixture();
    b.upgrade_costs.synthesis.clear();
    b.upgrade_costs.steps = vec![step(
        forte(Forte::Normal, 2),
        vec![item(7, 113), item(9, 113), item(2, 1100)],
    )];
    let a = &mut b.yields[0];
    a.sample_size = 550;
    a.drops[0].expected_quantity_per_run = 113. / 550.;
    a.drops.push(MaterialYield {
        item_id: 2,
        expected_quantity_per_run: 1.,
        source: "fixture".into(),
    });
    let mut second = a.clone();
    second.activity_id = 42;
    second.drops[0].item_id = 9;
    b.yields.push(second);
    let p = run(&b, &s, &[], 44000);
    assert_eq!(p.ranking[0].remaining_waveplates, 44000);
    assert_eq!(p.activities[0].runs, [(8, 550), (42, 550)].into());
    assert_eq!(p.budget.schedule.len(), 1);
}

#[test]
fn successive_forte_levels_share_fractional_drops_across_days() {
    let (mut b, s) = fixture();
    let a = forte(Forte::Normal, 2);
    let z = forte(Forte::Normal, 3);
    b.upgrade_costs.steps = vec![step(z, vec![item(7, 11)]), step(a, vec![item(7, 10)])];
    // Six runs per day at 1.5 each. Run seven finishes A, leaving half
    // an item. Seven more finish Z, split five and two across days 2 and 3.
    let p = run(&b, &s, &[], 240);
    assert_eq!(p.upgrades.blocked, [(AUGUSTA, z)]);
    assert_eq!(p.ranking.len(), 1);
    assert_eq!(
        p.budget
            .schedule
            .iter()
            .map(|r| (r.day, r.action, r.waveplates))
            .collect::<Vec<_>>(),
        [(1, a, 240), (2, a, 40), (2, z, 200), (3, z, 80)]
    );
}

#[test]
fn only_the_best_free_upgrade_can_spend_the_shared_balance() {
    let (mut b, s) = fixture();
    let a = forte(Forte::Normal, 2);
    let z = UpgradeTarget::MinorNode {
        resonator_id: AUGUSTA,
        node_index: 4,
    };
    let idle = forte(Forte::Skill, 2);
    b.upgrade_costs.steps = [idle, z, a].map(|t| step(t, vec![item(7, 3)])).into();
    // Three items pay for Normal. The node needs two more runs at 1.5 each.
    let p = run(&b, &s, &[item(7, 3)], 240);
    assert_eq!(p.upgrades.free.len(), 1);
    assert_eq!(p.upgrades.free[0].action, a);
    assert_eq!(p.ranking[0].action, z);
    assert_eq!(p.ranking[0].remaining_waveplates, 80);
    assert_eq!(p.budget.schedule[1].action, z);
    assert_eq!(p.budget.schedule[1].waveplates, 80);
    b.upgrade_costs.steps.reverse();
    assert_eq!(p, run(&b, &s, &[item(7, 3)], 240));

    // The idle skill could take the last item, but contributes no DPS.
    // Keep that item for the node, which now needs three of its four.
    b.upgrade_costs.steps = vec![
        step(idle, vec![item(7, 1)]),
        step(z, vec![item(7, 4)]),
        step(a, vec![item(7, 3)]),
    ];
    let p = run(&b, &s, &[item(7, 4)], 240);
    assert_eq!(p.upgrades.free[1].action, idle);
    assert_eq!(p.ranking[0].remaining_waveplates, 80);
    assert_eq!(p.budget.schedule[1].waveplates, 80);
}

#[test]
fn minor_nodes_require_their_column_ascension_and_lower_node() {
    let (mut b, mut s) = fixture();
    let levels = &mut b.entities.resonators[0].levels;
    for ascension in 1..6 {
        let mut row = levels[0].clone();
        row.ascension = ascension;
        levels.push(row);
    }
    for (i, min) in [3, 5, 2, 4, 2, 4, 3, 5].into_iter().enumerate() {
        let node = UpgradeTarget::MinorNode {
            resonator_id: AUGUSTA,
            node_index: i as u8,
        };
        b.upgrade_costs.steps = vec![step(node, vec![item(7, 1)])];
        s.resonators[0].minor_nodes = [true; 8];
        s.resonators[0].minor_nodes[i] = false;
        s.resonators[0].ascension = min - 1;
        assert_eq!(run(&b, &s, &[], 240).upgrades.blocked, [(AUGUSTA, node)]);
        s.resonators[0].ascension = min;
        assert_eq!(run(&b, &s, &[], 240).ranking[0].action, node);
        if i % 2 == 1 {
            s.resonators[0].minor_nodes[i - 1] = false;
            assert_eq!(run(&b, &s, &[], 240).upgrades.blocked, [(AUGUSTA, node)]);
        }
    }
}

#[test]
fn scarce_items_go_to_the_highest_ready_gain_even_when_it_costs_more() {
    let (mut b, s) = fixture();
    let normal = forte(Forte::Normal, 2);
    let node = UpgradeTarget::MinorNode {
        resonator_id: AUGUSTA,
        node_index: 4,
    };
    b.upgrade_costs.steps = vec![
        step(node, vec![item(999, 1)]),
        step(normal, vec![item(999, 1), item(7, 1)]),
    ];
    let p = run(&b, &s, &[item(999, 1)], 240);
    assert!(p.upgrades.free.is_empty());
    assert_eq!(p.upgrades.unranked[0].action, node);
    assert_eq!(p.ranking[0].action, normal);
    assert_eq!(p.budget.schedule[0].waveplates, 40);

    // Normal 2 spends the first boss item. Normal 3 needs 20 runs,
    // but gets the second boss item even though the node takes one run.
    let next = forte(Forte::Normal, 3);
    b.upgrade_costs.steps[0].materials.push(item(7, 1));
    b.upgrade_costs
        .steps
        .push(step(next, vec![item(999, 1), item(7, 30)]));
    let p = run(&b, &s, &[item(999, 2)], 240);
    assert_eq!(p.budget.schedule[0].action, normal);
    assert!(p.budget.schedule[1..].iter().all(|r| r.action == next));
    assert_eq!(
        p.budget.schedule.iter().map(|r| r.waveplates).sum::<u32>(),
        840
    );
    b.upgrade_costs.steps.reverse();
    assert_eq!(p, run(&b, &s, &[item(999, 2)], 240));
}

#[test]
fn zero_gain_leaves_the_budget_unassigned() {
    let (mut b, s) = fixture();
    b.upgrade_costs.steps = vec![step(forte(Forte::Skill, 2), vec![item(7, 1)])];
    let p = run(&b, &s, &[], 240);
    assert_eq!(p.ranking[0].dps_gain_per60_wp, 0.);
    assert!(p.budget.schedule.is_empty() && p.activities.is_empty());
}

#[test]
fn free_intermediate_level_appears_on_its_completion_day() {
    let (mut b, s) = fixture();
    let [a, mid, z] = [2, 3, 4].map(|level| forte(Forte::Normal, level));
    // Two runs give three items. Two pay for level 2, the spare pays for 3.
    b.upgrade_costs.steps = vec![
        step(a, vec![item(7, 2)]),
        step(mid, vec![item(7, 1)]),
        step(z, vec![item(7, 1)]),
    ];
    let p = run(&b, &s, &[], 40);
    assert_eq!(
        p.budget
            .schedule
            .iter()
            .map(|r| (r.day, r.action, r.waveplates))
            .collect::<Vec<_>>(),
        [(1, a, 40), (2, a, 40), (2, mid, 0), (3, z, 40)]
    );
    assert_eq!(p.activities.len(), p.budget.schedule.len());
    assert!(p.activities[2].runs.is_empty());
}

#[test]
fn seven_potions_cover_two_levels_and_charge_seven_fees() {
    let (mut b, mut s) = fixture();
    s.resonators[0].level = 80;
    let levels = &mut b.entities.resonators[0].levels;
    for level in 80..=82 {
        let mut row = levels[0].clone();
        row.level = level;
        row.base_atk_points = f64::from(level) * 5.;
        levels.push(row);
    }
    b.upgrade_costs.exp_items = vec![ExpItem {
        item_id: 43010004,
        kind: ExpKind::Resonator,
        exp_per_item: 20000,
        shell_credits_per_item: Some(7000),
    }];
    b.upgrade_costs.steps = [(81, 67400), (82, 69400)]
        .map(|(to_level, exp)| UpgradeCost {
            exp,
            ..step(
                UpgradeTarget::ResonatorLevel {
                    resonator_id: AUGUSTA,
                    to_level,
                },
                vec![],
            )
        })
        .into();
    // Four potions leave 12,600 EXP. Three more cover the remaining 56,800.
    b.yields[0].drops[0].item_id = 2;
    b.yields[0].drops[0].expected_quantity_per_run = 7000.;
    let p = run(&b, &s, &[item(43010004, 7)], 280);
    assert_eq!(p.budget.schedule.len(), 2);
    assert_eq!(p.budget.schedule[1].action, b.upgrade_costs.steps[1].target);
    assert_eq!(p.budget.schedule[0].waveplates, 160);
    assert_eq!(p.budget.schedule[1].waveplates, 120);
}

#[test]
fn weapon_exp_covers_the_next_level_but_stops_at_ascension() {
    let (mut b, mut s) = fixture();
    let w = &mut s.weapons[0];
    w.level = 78;
    w.ascension = 5;
    let weapon_id = w.weapon_id;
    let levels = &mut b
        .entities
        .weapons
        .iter_mut()
        .find(|w| w.id == weapon_id)
        .unwrap()
        .levels;
    for (level, ascension) in [(78, 5), (79, 5), (80, 5), (80, 6), (81, 6)] {
        let mut row = levels[0].clone();
        row.level = level;
        row.ascension = ascension;
        row.base_atk_points = f64::from(level + ascension) * 5.;
        levels.push(row);
    }
    b.upgrade_costs.exp_items = vec![ExpItem {
        item_id: 43020004,
        kind: ExpKind::Weapon,
        exp_per_item: 20000,
        shell_credits_per_item: Some(8000),
    }];
    let level = |to_level| UpgradeTarget::WeaponLevel {
        weapon_id,
        to_level,
    };
    let ascend = UpgradeTarget::WeaponAscension {
        weapon_id,
        to_ascension: 6,
    };
    b.upgrade_costs.steps = [81, 80, 79]
        .map(|n| UpgradeCost {
            exp: 5000,
            ..step(level(n), vec![])
        })
        .into();
    b.upgrade_costs.steps.push(step(ascend, vec![]));
    // One core covers both levels before ascension. The other 10,000 EXP expires.
    let p = run(&b, &s, &[item(43020004, 1), item(2, 8000)], 240);
    assert_eq!(
        p.budget
            .schedule
            .iter()
            .map(|r| r.action)
            .collect::<Vec<_>>(),
        [level(79), level(80), ascend]
    );
}

#[test]
fn diagnostic_includes_materials_first_needed_after_a_prerequisite() {
    use wuwakit_solver::search::diagnostic::{Action, diagnostic};
    let (mut b, s) = fixture();
    b.upgrade_costs.synthesis.clear();
    b.upgrade_costs.steps = vec![
        step(forte(Forte::Normal, 2), vec![item(7, 1)]),
        step(forte(Forte::Normal, 3), vec![item(99, 1)]),
    ];
    let mut activity = b.yields[0].clone();
    activity.activity_id = 99;
    activity.drops[0].item_id = 99;
    b.yields.push(activity);
    let p = run(&b, &s, &[], 240);
    assert_eq!(p.budget.schedule.len(), 2);
    let account = wuwakit_schema::validate_wos_json(include_str!(
        "../../../../tests/golden/patch/valid.json"
    ))
    .unwrap();
    let result = diagnostic(&b, &account, &s, Action::Farming(&p)).unwrap();
    assert_eq!(result.coverage.unknown_materials, [7, 99]);
}
