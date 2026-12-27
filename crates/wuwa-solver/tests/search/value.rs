use super::*;
use wuwakit_schema::{ExactTuning, FullTuning, ResonatorTuning, StatKey::*, TuningResult};
use wuwakit_solver::{
    search::value::Advice,
    tuning::{Plan, tune},
};

fn setup() -> (GameDataBundle, SolverSnapshot) {
    let (mut b, mut s) = fixture();
    // Two tiers with unequal weights keep the repeated-search oracle small.
    let row = &b.echo_tables.substats[0];
    b.echo_tables.substats = [
        AtkFlat,
        DefFlat,
        CritRate,
        CritDmg,
        HpFlat,
        DefPct,
        EnergyRegen,
        HpPct,
        AtkPct,
        SkillDmg,
        BasicDmg,
        HeavyDmg,
        LiberationDmg,
    ]
    .map(|key| {
        let mut r = row.clone();
        r.key = key;
        r
    })
    .into();
    let target = &mut s.echoes[1];
    target.owner = EquipmentOwner::Equipped(AUGUSTA);
    target.slot = Some(1);
    target.fingerprint = "ab".repeat(32);
    target
        .substats
        .extend([data::roll(DefFlat, 7.), data::roll(HpPct, 7.)]);
    (b, s)
}

fn fit(result: TuningResult) -> ResonatorTuning {
    let TuningResult::Advice {
        mut fits,
        verdict: None,
        ..
    } = result
    else {
        panic!()
    };
    assert_eq!(fits.len(), 1);
    fits.remove(0)
}

#[test]
fn equipped_and_floor_rescue_match_repeated_search() {
    for limit in [3, 12] {
        let (mut b, mut s) = setup();
        if limit == 3 {
            b.resonator_defaults[0].required_sonata_id = None;
            b.resonator_defaults[0].energy_regen_floor_pct = 108.;
        }
        let id = s.echoes[1].instance_id;
        let result = fit(Advice::new(&b, &s, id, limit, None)
            .unwrap()
            .start()
            .finish()
            .unwrap());
        let FullTuning::Exact(full) = result.full_tuning else {
            panic!()
        };
        let baseline = exhaustive(
            &b,
            &s,
            AUGUSTA,
            &Search {
                exclude: &[id],
                cost_limit: limit,
                ..Default::default()
            },
        )
        .unwrap()
        .builds[0]
            .score;
        for (plan, actual) in [(Plan::Next, result.next_tune), (Plan::Full, full)] {
            let ExactTuning::WithBaseline {
                upgrade_probability,
                expected_gain_pct,
                shortlist_truncated: false,
                cost,
                ..
            } = actual
            else {
                panic!()
            };
            assert_eq!(cost.expected_echo_exp, 0);
            let mut chance = 0.;
            let mut gain = 0.;
            let tuning = tune(&s.echoes[1], &b.echo_tables, &[], plan).unwrap();
            for outcome in tuning.outcomes {
                s.echoes[1].substats.extend_from_slice(outcome.rolls());
                let search = exhaustive(
                    &b,
                    &s,
                    AUGUSTA,
                    &Search {
                        include: &[id],
                        cost_limit: limit,
                        ..Default::default()
                    },
                )
                .unwrap();
                s.echoes[1].substats.truncate(3);
                if let Some(best) = search
                    .builds
                    .first()
                    .filter(|x| x.score as f32 > baseline as f32)
                {
                    chance += outcome.probability;
                    gain += outcome.probability * 100. * (best.score - baseline) / baseline;
                }
            }
            if limit == 3 && plan == Plan::Next {
                // Only the upper ER tier can replace the existing ER piece.
                assert!((chance - 0.025).abs() < 1e-12);
            }
            assert!((chance - upgrade_probability).abs() < 1e-12);
            assert!((gain - expected_gain_pct).abs() < 1e-10);
        }
    }
}

#[test]
fn missing_baseline_and_finished_piece() {
    let (b, mut s) = setup();
    let id = s.echoes[1].instance_id;
    let run = |s: &SolverSnapshot| {
        Advice::new(&b, s, id, 3, None)
            .unwrap()
            .start()
            .finish()
            .unwrap()
    };
    let result = fit(run(&s));
    assert!(matches!(result.next_tune, ExactTuning::NoBaseline { .. }));
    assert!(matches!(
        result.full_tuning,
        FullTuning::Exact(ExactTuning::NoBaseline { .. })
    ));
    s.echoes[1]
        .substats
        .extend([data::roll(CritDmg, 7.), data::roll(HeavyDmg, 7.)]);
    assert_eq!(run(&s), TuningResult::FullyTuned {});
}

#[test]
fn sampled_with_level_gain_is_independent_of_order_and_budget() {
    let (mut b, mut s) = setup();
    b.resonator_defaults[0].required_sonata_id = None;
    s.echoes.remove(0);
    s.echoes.truncate(2);
    let echo = &mut s.echoes[0];
    let id = echo.instance_id;
    echo.substats.truncate(2);
    echo.level = 10;
    for level in [10, 15] {
        let mut row = b
            .echo_tables
            .main_stats
            .iter()
            .find(|r| r.cost == 3)
            .unwrap()
            .clone();
        row.level = level;
        row.fixed.value = 1.;
        for stat in &mut row.variable {
            stat.value = 1.;
        }
        b.echo_tables.main_stats.push(row);
    }
    let advice = Advice::new(&b, &s, id, 3, None).unwrap();
    let mut steps = advice.start();
    assert!(!steps.step(0).unwrap());
    while !steps.step(7).unwrap() {}
    let result = steps.finish().unwrap();
    s.echoes.reverse();
    let reversed = Advice::new(&b, &s, id, 3, None).unwrap();
    #[cfg(not(target_arch = "wasm32"))]
    assert_eq!(result, reversed.parallel().unwrap());
    let fit = fit(result);
    let ExactTuning::WithBaseline {
        upgrade_probability,
        cost,
        ..
    } = fit.next_tune
    else {
        panic!()
    };
    assert_eq!(upgrade_probability, 0.);
    assert!(cost.expected_echo_exp > 0 && cost.echo_exp_estimated);
    let FullTuning::Estimated {
        upgrade_probability,
        expected_gain_pct,
        upgrade_probability_standard_error,
        expected_gain_pct_standard_error,
        ..
    } = fit.full_tuning
    else {
        panic!()
    };
    assert!(upgrade_probability > 0. && expected_gain_pct > 0.);
    assert!(upgrade_probability_standard_error <= 0.005);
    assert!(expected_gain_pct_standard_error > 0.);
}

#[test]
fn exact_costs_and_shortlist_scope_survive_missing_baseline() {
    let (b, mut s) = setup();
    let id = s.echoes[1].instance_id;
    let advice = Advice::new(&b, &s, id, 3, Some(2)).unwrap();
    assert_eq!(advice.shell_credits(Plan::Next), Some(2000));
    assert_eq!(advice.shell_credits(Plan::Full), Some(4000));
    let fit = fit(advice.start().finish().unwrap());
    assert!(matches!(
        fit.full_tuning,
        FullTuning::Exact(ExactTuning::NoBaseline {
            shortlist_truncated: true,
            ..
        })
    ));
    s.echoes[1].rarity = 4;
    assert_eq!(
        Advice::new(&b, &s, id, 3, None)
            .unwrap()
            .start()
            .finish()
            .unwrap(),
        TuningResult::NoTuningData {}
    );
}

#[test]
fn missing_gear_limits_tuning_scope() {
    let (b, mut s) = setup();
    s.unknown_fields.push(UnknownField {
        record: SnapshotRecord::Weapon(Uuid::from_u128(100)),
        path: "level".into(),
        code: ValidationCode::MissingField,
    });
    let result = fit(Advice::new(&b, &s, s.echoes[1].instance_id, 3, None)
        .unwrap()
        .start()
        .finish()
        .unwrap());
    assert!(matches!(
        result.next_tune,
        ExactTuning::NoBaseline {
            shortlist_truncated: true,
            ..
        }
    ));
}
