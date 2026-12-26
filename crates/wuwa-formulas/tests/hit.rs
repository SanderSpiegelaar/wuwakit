// Wuthering Tools (ryanbenson/wuthering-waves-optimizer, GPL-3.0)
// tests/calculator/{calculator,enemyDefenseLevel}.test.ts at 3f0ba84fa68385f545011fa40c25f399db400dae
// 2026-12-26: Adapted single-hit cases to numeric Rust inputs and added boundary checks.

use wuwakit_formulas::{HitError, HitInput, hit};

const EXAMPLE: HitInput = HitInput {
    character_level: 90,
    enemy_level: 90,
    enemy_base_def: Some(800.0),
    scaling_stat: 2000.0,
    skill_multiplier: 1.0,
    skill_bonus: 0.3,
    specific_skill_bonus: 0.0,
    elemental_bonus: 0.0,
    deepen: 0.0,
    special_multiplier: 0.0,
    total_damage: 0.0,
    endgame_total_damage: 0.0,
    def_ignore: 0.0,
    def_reduction: 0.0,
    enemy_resistance: 0.1,
    resistance_reduction: 0.0,
    resistance_ignore: 0.0,
    crit_rate: 0.5,
    crit_damage: 2.5,
};

const UNIT: HitInput = HitInput {
    scaling_stat: 1.0,
    skill_bonus: 0.0,
    enemy_base_def: Some(0.0),
    enemy_resistance: 0.0,
    ..EXAMPLE
};

fn close(actual: f64, expected: f64) {
    assert!((actual - expected).abs() < 1e-10, "{actual} != {expected}");
}

#[test]
fn readme_example() {
    let damage = hit(&EXAMPLE).unwrap();
    assert!((damage.non_crit - 1173.1).abs() < 0.1);
    assert!((damage.crit - 2932.8).abs() < 0.1);
    assert!((damage.expected - 2052.9).abs() < 0.1);
}

#[test]
fn calcharo_basic_attack_one() {
    // At level 70 vs 81 the DEF factor is 1360 / 2800, matching WT's rounded 0.4857142857.
    let damage = hit(&HitInput {
        character_level: 70,
        enemy_level: 81,
        scaling_stat: 930.0,
        skill_multiplier: 0.2942,
        skill_bonus: 0.12,
        ..EXAMPLE
    })
    .unwrap();
    assert!((damage.non_crit - 133.9574975960601).abs() < 1e-8);
    assert_eq!(damage.non_crit.round(), 134.0);
}

#[test]
fn additive_bonuses_then_deepen() {
    for (skill_bonus, specific_skill_bonus, elemental_bonus, deepen, expected) in [
        (0.0, 0.0, 0.0, 0.0, 1.0),
        (0.5, 0.0, 0.0, 0.0, 1.5),
        (0.5, 1.2, 0.0, 0.0, 2.7),
        (0.5, 1.2, 1.5, 0.0, 4.2),
        (0.5, 1.2, 1.5, 0.38, 5.796),
    ] {
        let input = HitInput {
            skill_bonus,
            specific_skill_bonus,
            elemental_bonus,
            deepen,
            ..UNIT
        };
        close(hit(&input).unwrap().non_crit, expected);
    }
}

#[test]
fn independent_damage_multipliers() {
    for (special_multiplier, total_damage, endgame_total_damage, expected) in [
        (0.2, 0.1, 0.0, 1320.0),
        (0.0, 0.1, 0.1, 1210.0),
        (0.0, 0.0, 0.1, 1100.0),
    ] {
        let input = HitInput {
            scaling_stat: 1000.0,
            special_multiplier,
            total_damage,
            endgame_total_damage,
            ..UNIT
        };
        close(hit(&input).unwrap().non_crit, expected);
    }
}

#[test]
fn resistance_halves_only_excess_reduction() {
    for (enemy_resistance, resistance_reduction, resistance_ignore, expected) in [
        (0.2, 0.0, 0.0, 0.8),
        (0.2, 0.15, 0.0, 0.95),
        (0.2, 0.2, 0.0, 1.0),
        (0.2, 0.3, 0.0, 1.05),
        (-0.2, 0.3, 0.0, 1.35),
        (1.0, 0.0, 0.0, 0.0),
        (0.2, 0.05, 0.1, 0.95),
        (0.2, 0.0, 0.15, 0.95),
        (0.1, 0.05, 0.1, 1.025),
    ] {
        let input = HitInput {
            enemy_resistance,
            resistance_reduction,
            resistance_ignore,
            ..UNIT
        };
        close(hit(&input).unwrap().non_crit, expected);
    }
}

#[test]
fn defense_by_level_and_ignore() {
    for (character_level, enemy_level, def_ignore, expected) in [
        (100, 100, 0.0, 0.5012531328320802),
        (20, 20, 0.0, 0.502092050209205),
        (80, 80, 0.0, 0.5013927576601671),
        (90, 81, 0.0, 0.5135135135135135),
        (80, 100, 0.0, 0.47493403693931396),
        (80, 100, 0.15, 0.5155377344980667),
    ] {
        let input = HitInput {
            character_level,
            enemy_level,
            def_ignore,
            enemy_base_def: None,
            ..UNIT
        };
        close(hit(&input).unwrap().non_crit, expected);
    }
    for base in [0.0, 800.0, 1600.0] {
        let input = HitInput {
            enemy_base_def: Some(base),
            def_ignore: 1.0,
            ..UNIT
        };
        close(hit(&input).unwrap().non_crit, 1.0);
    }
    for (def_ignore, def_reduction, remaining) in
        [(0.0, 0.0, 1.0), (0.2, 0.0, 0.8), (0.2, 0.5, 0.4)]
    {
        let input = HitInput {
            enemy_base_def: Some(1600.0),
            def_ignore,
            def_reduction,
            ..UNIT
        };
        close(
            hit(&input).unwrap().non_crit,
            1520.0 / (1520.0 + 3024.0 * remaining),
        );
    }
}

#[test]
fn missing_base_def_is_reported_for_each_hit() {
    for skill_multiplier in [0.5, 0.5, 0.3] {
        let input = HitInput {
            skill_multiplier,
            ..EXAMPLE
        };
        let explicit = hit(&input).unwrap();
        let fallback = hit(&HitInput {
            enemy_base_def: None,
            ..input
        })
        .unwrap();
        assert!(fallback.used_default_enemy_base_def);
        assert_eq!(fallback.enemy_base_def, 800.0);
        assert!(!explicit.used_default_enemy_base_def);
        assert_eq!(fallback.non_crit, explicit.non_crit);
        let high = hit(&HitInput {
            enemy_base_def: Some(1600.0),
            ..input
        })
        .unwrap();
        close(high.non_crit / explicit.non_crit, 3032.0 / 4544.0);
    }
}

#[test]
fn excess_crit_rate_only_caps_expectation() {
    let damage = hit(&HitInput {
        crit_rate: 1.4,
        ..UNIT
    })
    .unwrap();
    assert_eq!(damage.non_crit, 1.0);
    assert_eq!(damage.crit, 2.5);
    assert_eq!(damage.expected, 2.5);
}

#[test]
fn rejects_non_finite_inputs_before_defaults_or_caps() {
    for input in [
        HitInput {
            skill_multiplier: f64::NAN,
            ..EXAMPLE
        },
        HitInput {
            crit_rate: f64::INFINITY,
            ..EXAMPLE
        },
        HitInput {
            enemy_base_def: Some(f64::NEG_INFINITY),
            ..EXAMPLE
        },
    ] {
        assert_eq!(hit(&input).unwrap_err(), HitError::NonFiniteInput);
    }
}

#[test]
fn rejects_damage_overflow() {
    let input = HitInput {
        scaling_stat: f64::MAX,
        ..UNIT
    };
    assert_eq!(hit(&input).unwrap_err(), HitError::NonFiniteDamage);
}
