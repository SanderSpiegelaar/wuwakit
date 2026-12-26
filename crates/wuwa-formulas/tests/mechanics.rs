// Wuthering Tools (ryanbenson/wuthering-waves-optimizer, GPL-3.0)
// tests/calculator/{calculator,enemyDefenseLevel}.test.ts, tests/utils/damageFormula.test.ts,
// src/characters/{Verina,Augusta}/liberationAttacks.ts at 3f0ba84fa68385f545011fa40c25f399db400dae
// 2026-12-26: Adapted numeric cases to single hits and strict bundle lookups.

use std::collections::HashMap;
use wuwakit_formulas::{
    DamageInput, HitError, Mechanic, Outcome, Status, Support, SupportInput, TuneInput,
    Verification, damage, support,
};

fn close(actual: f64, expected: f64) {
    assert!((actual - expected).abs() < 1e-8, "{actual} != {expected}");
}

#[test]
fn verina_healing_and_augusta_shield() {
    let verina = SupportInput {
        scaling_stat: 2000.,
        flat: 950.,
        multiplier: 0.238,
        bonus: 0.,
        talent_add: 0.,
        talent_bonus: 0.,
    };
    let heal = Support::Healing { special_bonus: 0. };
    let shield = Support::Shield;
    let result = support(&verina, heal).unwrap();
    close(result.value, 1426.);
    assert_eq!(result.verification, Verification::Unverified);
    let augusta = SupportInput {
        scaling_stat: 20000.,
        flat: 650.,
        multiplier: 0.05,
        ..verina
    };
    close(support(&augusta, shield).unwrap().value, 1650.);
    let example = SupportInput {
        scaling_stat: 5000.,
        flat: 1000.,
        multiplier: 0.2,
        ..verina
    };
    close(support(&example, heal).unwrap().value * 3., 6000.);
    close(support(&example, shield).unwrap().value * 2., 4000.);
    let buffed = SupportInput {
        talent_add: 0.1,
        talent_bonus: 0.5,
        bonus: 0.2,
        ..example
    };
    close(
        support(&buffed, Support::Healing { special_bonus: 0.1 })
            .unwrap()
            .value,
        4950.,
    );
    close(support(&buffed, shield).unwrap().value, 3900.);
}

const BASE: DamageInput = DamageInput {
    level: 90,
    enemy_level: 90,
    enemy_base_def: None,
    enemy_resistance: 0.1,
    resistance_reduction: 0.,
    def_reduction: 0.,
    talent_multiplier: 1.,
    crit_rate: 0.5,
    crit_damage: 2.,
};

#[test]
fn stack_damage_uses_percent_reduction_and_status_amplify() {
    use Status::*;
    let levels = HashMap::from([(90, 3674.)]);
    for (kind, pct) in [
        (SpectroFrazzle, 78.78),
        (AeroErosion, 225.),
        (FusionBurst, 220.58),
        (GlacioChafe, 64.34),
        (ElectroFlare { rage: None }, 131.30),
    ] {
        let stacks = HashMap::from([(3, pct)]);
        for (def, enemy) in [(None, 1512.), (Some(800.), 1512.), (Some(1600.), 3024.)] {
            let input = DamageInput {
                enemy_base_def: def,
                ..BASE
            };
            let result = damage(
                &input,
                Mechanic::Stacked {
                    status: kind,
                    table: &stacks,
                    stacks: 3,
                    amplify: 0.2,
                },
                &levels,
            )
            .unwrap();
            let expected = 36.74 * pct * 1520. / (1520. + enemy) * 0.9 * 1.2;
            close(result.value.non_crit, expected);
            close(result.value.crit, 2. * expected);
            close(result.value.expected, 1.5 * expected);
            assert_eq!(result.verification, Verification::Unverified);
        }
    }
    let input = DamageInput {
        enemy_level: 100,
        enemy_resistance: 0.2,
        resistance_reduction: 0.1,
        ..BASE
    };
    let stacks = HashMap::from([(1, 30.)]);
    close(
        damage(
            &input,
            Mechanic::Stacked {
                status: SpectroFrazzle,
                table: &stacks,
                stacks: 1,
                amplify: 0.,
            },
            &levels,
        )
        .unwrap()
        .value
        .non_crit,
        1102.2 * 0.9 * 1520. / 3112.,
    );
}

#[test]
fn flare_uses_full_kit_multiplier_and_adds_rage_motion_value() {
    let levels = HashMap::from([(90, 3674.)]);
    let table = HashMap::from([(1, 50.), (8, 334.55), (10, 415.85), (16, 1247.56)]);
    for (stacks, pct) in [(1, 50.), (8, 334.55), (10, 415.85), (16, 1247.56)] {
        for talent_multiplier in [0., 0.4, 0.42, 1.75, 2., 2.1, 15., 40., 42.] {
            for (rage, extra) in [(None, 0.), (Some(1), 50.)] {
                let input = DamageInput {
                    talent_multiplier,
                    ..BASE
                };
                let kind = Mechanic::Stacked {
                    status: Status::ElectroFlare { rage },
                    table: &table,
                    stacks,
                    amplify: 0.,
                };
                close(
                    damage(&input, kind, &levels).unwrap().value.non_crit,
                    36.74 * (pct + extra) * talent_multiplier * 1520. / 3032. * 0.9,
                );
            }
        }
    }
}

const TUNE: TuneInput = TuneInput {
    amp: 16.,
    class_multiplier: Some(14.),
    boost: 0.,
    bonus: 0.,
    special: 0.,
    resistance_ignore: 0.,
};

#[test]
fn concord_ignores_all_def_and_tune_bonuses_multiply() {
    let levels = HashMap::from([(90, 716.22)]);
    for (def, enemy) in [(None, 1512.), (Some(800.), 1512.), (Some(1600.), 3024.)] {
        let input = DamageInput {
            enemy_base_def: def,
            ..BASE
        };
        let regular = damage(
            &input,
            Mechanic::TuneBreak {
                tune: TUNE,
                def_ignore: 0.,
            },
            &levels,
        )
        .unwrap();
        let concord = damage(&input, Mechanic::TuneConcord(TUNE), &levels).unwrap();
        close(
            regular.value.non_crit,
            716.22 * 224. * 0.9 * 1520. / (1520. + enemy),
        );
        close(concord.value.non_crit, 716.22 * 224. * 0.9);
        let scenario = Outcome::scenario(
            regular.value.expected + concord.value.expected,
            [
                Verification::Verified,
                concord.verification,
                Verification::Verified,
            ],
        );
        assert_eq!(scenario.verification, Verification::Unverified);
    }
    let tune = TuneInput {
        amp: 1.,
        boost: 0.2,
        bonus: 0.3,
        special: 0.5,
        resistance_ignore: 0.1,
        ..TUNE
    };
    let result = damage(
        &BASE,
        Mechanic::TuneBreak {
            tune,
            def_ignore: 0.5,
        },
        &levels,
    )
    .unwrap();
    close(
        result.value.expected,
        716.22 * 14. * 1.2 * 1.3 * 1.5 * 1520. / 2276. * 1.5,
    );
}

#[test]
fn bite_uses_forte_without_stacks_or_crit() {
    let levels = HashMap::from([(90, 3674.)]);
    let kind = Mechanic::GlacioBite {
        forte: 1.02,
        amplify: 0.5,
        special: 0.2,
        total: 0.1,
        endgame: 0.3,
    };
    let result = damage(&BASE, kind, &levels).unwrap().value;
    let expected = 3674. * 1.02 * 1.5 * 1.2 * 1.1 * 1.3 * 0.9 * 1520. / 3032.;
    for amount in [result.non_crit, result.crit, result.expected] {
        close(amount, expected);
    }
}

#[test]
fn missing_rows_and_invalid_numbers_are_errors() {
    let tune = Mechanic::TuneConcord(TUNE);
    let levels = HashMap::from([(90, 716.22)]);
    assert_eq!(
        damage(&DamageInput { level: 89, ..BASE }, tune, &levels),
        Err(HitError::MissingLevel(89))
    );
    let table = HashMap::from([(1, 50.)]);
    for (stacks, rage, missing) in [(0, None, 0), (2, None, 2), (1, Some(3), 3)] {
        let kind = Mechanic::Stacked {
            status: Status::ElectroFlare { rage },
            table: &table,
            stacks,
            amplify: 0.,
        };
        assert_eq!(
            damage(&BASE, kind, &levels),
            Err(HitError::MissingStacks(missing))
        );
    }
    assert_eq!(
        damage(
            &BASE,
            Mechanic::TuneConcord(TuneInput {
                class_multiplier: None,
                ..TUNE
            }),
            &levels
        ),
        Err(HitError::MissingClass)
    );
    for bad in [f64::NAN, f64::INFINITY, -1.] {
        assert!(
            damage(
                &DamageInput {
                    crit_rate: bad,
                    ..BASE
                },
                tune,
                &levels
            )
            .is_err()
        );
        assert!(damage(&BASE, tune, &HashMap::from([(90, bad)])).is_err());
        assert!(
            support(
                &SupportInput {
                    scaling_stat: 1.,
                    flat: bad,
                    multiplier: 1.,
                    bonus: 0.,
                    talent_add: 0.,
                    talent_bonus: 0.
                },
                Support::Shield
            )
            .is_err()
        );
    }
    assert_eq!(
        damage(&BASE, tune, &HashMap::from([(90, f64::MAX)])),
        Err(HitError::NonFiniteDamage)
    );
}

#[test]
fn negative_enemy_resistance_and_def_ignore_above_one() {
    let levels = HashMap::from([(90, 1000.)]);
    let run = |enemy_resistance, def_ignore| {
        damage(
            &DamageInput {
                enemy_resistance,
                resistance_reduction: 0.,
                ..BASE
            },
            Mechanic::TuneBreak {
                tune: TUNE,
                def_ignore,
            },
            &levels,
        )
        .unwrap()
        .value
        .non_crit
    };
    close(run(-0.2, 0.) / run(0., 0.), 1.2);
    close(run(0., 2.), run(0., 1.));
}
