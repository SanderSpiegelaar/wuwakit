// Wuthering Tools (GPL-3.0), ryanbenson/wuthering-waves-optimizer
// 3f0ba84fa68385f545011fa40c25f399db400dae, 2026-12-26.
// Ported fixed-slot cases from tests/echoes/{tuningOdds,levelingCost}.test.ts
// and EXP totals from src/echoes/levelingCost.ts. Tier checks use
// src/echoes/substatRollRates.ts rounded percentages against Kuro's notice.
use super::*;
use wuwakit_schema::{
    EchoItem, EquipmentOwner,
    StatKey::*,
    bundle::echo_tables::{EchoCosts, TierOdds},
    fingerprint,
};

fn tune(
    e: &EchoItem,
    tables: &EchoTables,
    exp_items: &[ExpItem],
    plan: Plan,
) -> Result<Tuning, TuningError> {
    let main_stat = e.main_stat.unwrap();
    let echo = SolverEcho {
        instance_id: e.instance_id,
        echo_id: e.echo_id,
        sonata_id: e.sonata_id.unwrap(),
        cost: e.cost.unwrap(),
        rarity: e.rarity.unwrap(),
        level: e.level.unwrap(),
        main_stat,
        second_main_stat: main_stat,
        substats: e.substats.clone().unwrap(),
        owner: EquipmentOwner::Unknown,
        fingerprint: fingerprint(e).unwrap(),
        slot: None,
    };
    super::tune(&echo, tables, exp_items, plan)
}

fn tables() -> EchoTables {
    let source: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../scripts/ingest/samples/substats/kuro-ko.json"
    ))
    .unwrap();
    let substats = [
        (AtkFlat, "고정 공격력"),
        (DefFlat, "고정 방어력"),
        (CritRate, "크리티컬"),
        (CritDmg, "크리티컬 피해"),
        (HpFlat, "고정 HP"),
        (DefPct, "방어력 보너스"),
        (EnergyRegen, "공명 효율"),
        (HpPct, "HP 보너스"),
        (AtkPct, "공격력 보너스"),
        (SkillDmg, "공명 스킬 피해 보너스"),
        (BasicDmg, "일반 공격 피해 보너스"),
        (HeavyDmg, "강공격 피해 보너스"),
        (LiberationDmg, "공명 해방 피해 보너스"),
    ]
    .into_iter()
    .map(|(key, name)| {
        let tiers: Vec<(f64, f64)> = serde_json::from_value(source["tiers"][name].clone()).unwrap();
        let (values, weights) = tiers.into_iter().unzip();
        SubstatTiers {
            rarity_stars: 5,
            key,
            values,
            odds: Some(TierOdds {
                weights,
                source: "kuro-ko".into(),
                confirmed: true,
            }),
        }
    })
    .collect();
    let cumulative = [
        0, 400, 1000, 1900, 3000, 4400, 6100, 8100, 10500, 13300, 16500, 20100, 24200, 28800,
        33900, 39600, 46000, 53100, 60900, 69600, 79100, 89600, 101100, 113700, 127500, 142600,
    ];
    EchoTables {
        main_stats: vec![],
        substats,
        costs: vec![EchoCosts {
            rarity_stars: 5,
            exp_per_level: cumulative.windows(2).map(|w| w[1] - w[0]).collect(),
            slot_unlock_levels: vec![5, 10, 15, 20, 25],
            tuners_per_tune: 10,
            shell_credits_per_tune: 2000,
        }],
    }
}

const TUBE: ExpItem = ExpItem {
    item_id: 1,
    kind: ExpKind::Echo,
    exp_per_item: 5000,
    shell_credits_per_item: Some(500),
};

fn echo(level: u8, rolls: Vec<StatRoll>) -> EchoItem {
    serde_json::from_value(serde_json::json!({
        "instanceId":"11111111-1111-4111-8111-111111111111","echoId":6001,"sonataId":12,
        "cost":4,"rarity":5,"level":level,"mainStat":{"key":"crit_rate","value":12.1},"substats":rolls
    })).unwrap()
}

fn check(outcomes: &[Outcome], existing: &[StatRoll]) {
    assert!((outcomes.iter().map(|o| o.probability).sum::<f64>() - 1.).abs() < 1e-12);
    for o in outcomes {
        for (i, r) in o.rolls().iter().enumerate() {
            assert!(
                !existing
                    .iter()
                    .chain(&o.rolls()[..i])
                    .any(|s| s.key == r.key)
            );
        }
    }
}

#[test]
fn exact_unordered_sets_and_normalized_weights() {
    let t = tables();
    let fresh = echo(0, vec![]);
    let one = tune(&fresh, &t, &[TUBE], Plan::Next).unwrap();
    assert_eq!(one.method, Method::Exact);
    let counts: Vec<_> = t.substats.iter().map(|s| s.values.len()).collect();
    let singles = counts.iter().sum::<usize>();
    let pairs = counts
        .iter()
        .enumerate()
        .map(|(i, n)| n * counts[..i].iter().sum::<usize>())
        .sum::<usize>();
    assert_eq!((singles, pairs), (96, 4240));
    assert_eq!(one.outcomes.len(), singles);
    check(&one.outcomes, &[]);
    for row in &t.substats {
        let wt: &[f64] = match row.key {
            CritRate | CritDmg => &[23.33, 23.33, 23.33, 8., 8., 8., 3., 3.],
            AtkFlat => &[6.8, 52.43, 37.86, 2.91],
            DefFlat => &[14.56, 44.66, 32.04, 8.74],
            _ => &[6.8, 7.77, 20.39, 24.27, 17.48, 14.56, 5.83, 2.91],
        };
        let weights = &row.odds.as_ref().unwrap().weights;
        assert_eq!(weights.len(), wt.len());
        for (i, &w) in weights.iter().enumerate() {
            assert_eq!((w * 100.).round() / 100., wt[i]);
            let roll = StatRoll {
                key: row.key,
                value: row.values[i],
            };
            assert_eq!(roll_quality(&t, 5, roll), Some((i + 1, wt.len())));
            let p = one
                .outcomes
                .iter()
                .find(|o| o.rolls() == [roll])
                .unwrap()
                .probability;
            assert!((p * 13. - w / weights.iter().sum::<f64>()).abs() < 1e-12);
        }
    }
    let two = enumerate(&available(&t, 5, &[]).unwrap(), 2);
    assert_eq!(two.len(), pairs);
    check(&two, &[]);
    let both = two
        .iter()
        .filter(|o| o.rolls()[0].key == CritRate && o.rolls()[1].key == CritDmg)
        .map(|o| o.probability)
        .sum::<f64>();
    assert!((both - 1. / 78.).abs() < 1e-12);
}

#[test]
fn double_crit() {
    let result = tune(&echo(0, vec![]), &tables(), &[TUBE], Plan::Full).unwrap();
    assert_eq!(result.method, Method::Sampled);
    assert_eq!(result.outcomes.len(), 10000);
    check(&result.outcomes, &[]);
    let p: f64 = 5. / 13. * 4. / 12.;
    let hits = result
        .outcomes
        .iter()
        .filter(|o| {
            [CritRate, CritDmg]
                .iter()
                .all(|&key| o.rolls().iter().any(|r| r.key == key))
        })
        .count();
    assert!((hits as f64 / 10000. - p).abs() < 4. * (p * (1. - p) / 10000.).sqrt());
}

#[test]
fn golden_draws_ignore_identity_and_order() {
    let mut t = tables();
    let mut e = echo(
        10,
        vec![
            StatRoll {
                key: AtkPct,
                value: 8.6,
            },
            StatRoll {
                key: HpFlat,
                value: 320.,
            },
        ],
    );
    let result = tune(&e, &t, &[TUBE], Plan::Full).unwrap();
    check(&result.outcomes, e.substats.as_ref().unwrap());
    assert_eq!(&fingerprint(&e).unwrap()[..16], "41baa235e4f54d83");
    for (o, expected) in result.outcomes.iter().zip([
        [(BasicDmg, 8.6), (CritRate, 7.5), (CritDmg, 21.)],
        [(CritRate, 7.5), (LiberationDmg, 8.6), (EnergyRegen, 10.)],
        [(AtkFlat, 30.), (BasicDmg, 10.1), (CritDmg, 17.4)],
    ]) {
        assert_eq!(
            o.rolls(),
            expected.map(|(key, value)| StatRoll { key, value })
        );
    }
    e.instance_id = Default::default();
    e.substats.as_mut().unwrap().reverse();
    t.substats.reverse();
    assert_eq!(
        result.outcomes,
        tune(&e, &t, &[TUBE], Plan::Full).unwrap().outcomes
    );
}

#[test]
fn levels_and_remaining_costs() {
    let t = tables();
    let mut e = echo(0, vec![]);
    let mut total = 0;
    let mut credits = 0;
    for (i, (exp, cost)) in [
        (4400, 2440),
        (16500, 5650),
        (39600, 9960),
        (79100, 15910),
        (142600, 24260),
    ]
    .into_iter()
    .enumerate()
    {
        let next = tune(&e, &t, &[TUBE], Plan::Next).unwrap();
        total += next.estimated_exp;
        credits += next.shell_credits.unwrap();
        assert_eq!((total, credits, next.tuners), (exp, cost, 10));
        assert_eq!(next.level, 5 * (i as u8 + 1));
        let full = tune(&e, &t, &[TUBE], Plan::Full).unwrap();
        assert_eq!(
            (full.estimated_exp, full.shell_credits.unwrap(), full.tuners),
            (
                142600 - exp + next.estimated_exp,
                24260 - cost + next.shell_credits.unwrap(),
                50 - i as u32 * 10
            )
        );
        if i >= 3 {
            assert_eq!(full.method, Method::Exact);
            check(&full.outcomes, e.substats.as_ref().unwrap());
        }
        e.level = Some(next.level);
        e.substats
            .as_mut()
            .unwrap()
            .push(next.outcomes[0].rolls()[0]);
    }
    assert_eq!(
        tune(&e, &t, &[], Plan::Next).unwrap_err(),
        TuningError::FullyTuned
    );
    e.substats.as_mut().unwrap().truncate(3);
    let full = tune(&e, &t, &[], Plan::Full).unwrap();
    assert_eq!(
        (
            full.level,
            full.estimated_exp,
            full.shell_credits,
            full.tuners
        ),
        (25, 0, Some(4000), 20)
    );
    e.level = Some(19);
    assert_eq!(
        tune(&e, &t, &[TUBE], Plan::Next).unwrap().estimated_exp,
        9500
    );
}

#[test]
fn values_without_odds_are_only_for_quality() {
    for rarity in [3, 4] {
        let mut t = tables();
        t.costs[0].rarity_stars = rarity;
        for row in &mut t.substats {
            row.rarity_stars = rarity;
            row.odds = None;
        }
        let mut e = echo(0, vec![]);
        e.rarity = Some(rarity);
        assert_eq!(
            roll_quality(
                &t,
                rarity,
                StatRoll {
                    key: CritRate,
                    value: 9.3
                }
            ),
            Some((6, 8))
        );
        assert_eq!(
            tune(&e, &t, &[TUBE], Plan::Next).unwrap_err(),
            TuningError::NoTuningData
        );
    }
}

#[test]
fn roll_quality_leaves_unknown_values_unknown() {
    let t = tables();
    assert_eq!(
        roll_quality(
            &t,
            5,
            StatRoll {
                key: CritRate,
                value: 7.3
            }
        ),
        None
    );
    assert_eq!(
        roll_quality(
            &t,
            4,
            StatRoll {
                key: CritRate,
                value: 7.5
            }
        ),
        None
    );
    assert_eq!(
        roll_quality(
            &t,
            5,
            StatRoll {
                key: CritRate,
                value: 6.3
            }
        ),
        Some((1, 8))
    );
}

#[test]
fn unknown_echo_price_hides_only_the_credits() {
    let t = tables();
    let fresh = echo(0, vec![]);
    let unpriced = ExpItem {
        shell_credits_per_item: None,
        ..TUBE
    };
    let other = ExpItem {
        kind: ExpKind::Weapon,
        ..TUBE
    };
    let conflicting = ExpItem {
        shell_credits_per_item: Some(600),
        ..TUBE
    };
    for items in [[unpriced, other], [TUBE, conflicting]] {
        let next = tune(&fresh, &t, &items, Plan::Next).unwrap();
        assert_eq!((next.estimated_exp, next.shell_credits), (4400, None));
        assert_eq!(next.outcomes.len(), 96);
    }
    let open = tune(&echo(8, vec![]), &t, &[], Plan::Next).unwrap();
    assert_eq!(
        (open.level, open.estimated_exp, open.shell_credits),
        (8, 0, Some(2000))
    );
}

fn odds(level: u8, current: &[StatKey], wanted: &[StatKey]) -> Result<TuningOdds, ValidationError> {
    tuning_odds(
        &TuningOddsRequest {
            level,
            current: current.to_vec(),
            wanted: wanted.to_vec(),
        },
        &tables(),
        &[TUBE],
    )
}

#[test]
fn fresh_echo_crit_odds() {
    let result = odds(0, &[], &[CritRate, CritDmg]).unwrap();
    assert_eq!(result.next_tune.at_least_one, 2. / 13.);
    assert_eq!(result.next_tune.all, 0.);
    let full = result.all_remaining;
    assert!((full.at_least_one - (1. - 8. / 13. * 7. / 12.)).abs() < 1e-12);
    assert!((full.all - 5. / 13. * 4. / 12.).abs() < 1e-12);
    assert_eq!(
        (
            full.tuners,
            full.estimated_exp,
            full.estimated_shell_credits
        ),
        (50, 142600, Some(24260))
    );
}

#[test]
fn calculator_example() {
    let result = odds(15, &[AtkPct, EnergyRegen, BasicDmg], &[CritRate, CritDmg]).unwrap();
    assert_eq!(
        result.next_tune,
        TuningOddsPlan {
            at_least_one: 2. / 10.,
            all: 0.,
            tuners: 10,
            estimated_exp: 39500,
            estimated_shell_credits: Some(5950),
        }
    );
    assert_eq!(
        result.all_remaining,
        TuningOddsPlan {
            at_least_one: 17. / 45.,
            all: 1. / 45.,
            tuners: 20,
            estimated_exp: 103000,
            estimated_shell_credits: Some(14300),
        }
    );
}

#[test]
fn unlocked_slots_need_no_levelling() {
    let result = odds(25, &[AtkPct, EnergyRegen, BasicDmg, CritRate], &[CritDmg]).unwrap();
    assert_eq!(result.next_tune, result.all_remaining);
    assert_eq!(
        result.next_tune,
        TuningOddsPlan {
            at_least_one: 1. / 9.,
            all: 1. / 9.,
            tuners: 10,
            estimated_exp: 0,
            estimated_shell_credits: Some(2000),
        }
    );
}

#[test]
fn either_crit_in_one_slot() {
    let result = odds(
        20,
        &[AtkPct, EnergyRegen, BasicDmg, HpFlat],
        &[CritRate, CritDmg],
    )
    .unwrap();
    assert_eq!(result.next_tune, result.all_remaining);
    assert_eq!(result.next_tune.at_least_one, 2. / 9.);
    assert_eq!(result.next_tune.all, 0.);
}

#[test]
fn fewer_unwanted_types_than_slots() {
    let wanted = [
        CritRate,
        CritDmg,
        AtkFlat,
        HpFlat,
        DefFlat,
        HpPct,
        DefPct,
        SkillDmg,
        HeavyDmg,
        LiberationDmg,
    ];
    for types in [&wanted[..9], &wanted[..]] {
        let result = odds(15, &[AtkPct, EnergyRegen, BasicDmg], types).unwrap();
        assert_eq!(result.next_tune.at_least_one, types.len() as f64 / 10.);
        assert_eq!(result.all_remaining.at_least_one, 1.);
        assert_eq!(result.all_remaining.all, 0.);
    }
}

#[test]
fn calculator_refusals() {
    for (level, current, wanted, message) in [
        (0, &[][..], &[][..], "Choose at least one substat you want."),
        (
            5,
            &[CritRate],
            &[CritRate],
            "This Echo already has that substat.",
        ),
        (
            4,
            &[AtkPct],
            &[CritRate],
            "An Echo opens one slot every 5 levels. Check the level or the substats.",
        ),
        (
            25,
            &[AtkPct, EnergyRegen, BasicDmg, HpFlat, DefFlat],
            &[CritRate],
            "All 5 slots are tuned.",
        ),
        (
            10,
            &[AtkPct, AtkPct],
            &[CritRate],
            "This Echo cannot have the same substat twice.",
        ),
        (
            0,
            &[],
            &[CritRate, CritRate],
            "Choose each wanted substat only once.",
        ),
        (26, &[], &[CritRate], "Choose an Echo level from +0 to +25."),
        (0, &[], &[HealingBonus], "Choose a valid Echo substat."),
        (
            5,
            &[HealingBonus],
            &[CritRate],
            "Choose a valid Echo substat.",
        ),
    ] {
        assert_eq!(odds(level, current, wanted).unwrap_err().message, message);
    }
}
