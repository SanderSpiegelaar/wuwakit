// Wuthering Tools (ryanbenson/wuthering-waves-optimizer, GPL-3.0)
// packages/formulas/src/index.ts and tests/calculator/{calculator,enemyDefenseLevel}.test.ts
// at 3f0ba84fa68385f545011fa40c25f399db400dae
// 2026-12-26: Ported single-hit factors and numeric tests to Rust with checked inputs.

//! Pure combat calculations for one displayed hit or support effect.

mod mechanics;
pub use mechanics::*;
pub mod effects;
pub mod scenario;
pub mod stats;

/// Final stats for a single hit. Use fractions for bonuses (0.3 for +30%)
/// and full multipliers for skill and crit damage (2.5 for 250%).
#[derive(Debug, Clone, Copy)]
pub struct HitInput {
    pub character_level: u16,
    pub enemy_level: u16,
    /// Only a missing scenario value defaults to 800.
    pub enemy_base_def: Option<f64>,
    pub scaling_stat: f64,
    pub skill_multiplier: f64,
    pub skill_bonus: f64,
    pub specific_skill_bonus: f64,
    pub elemental_bonus: f64,
    pub deepen: f64,
    pub special_multiplier: f64,
    pub total_damage: f64,
    pub endgame_total_damage: f64,
    pub def_ignore: f64,
    pub def_reduction: f64,
    pub enemy_resistance: f64,
    pub resistance_reduction: f64,
    pub resistance_ignore: f64,
    pub crit_rate: f64,
    pub crit_damage: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HitDamage {
    pub non_crit: f64,
    pub crit: f64,
    pub expected: f64,
    pub enemy_base_def: f64,
    pub used_default_enemy_base_def: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HitError {
    NonFiniteInput,
    NonFiniteDamage,
    NegativeInput,
    MissingLevel(u8),
    MissingStacks(u8),
    MissingClass,
    NotDamage,
    RequiresMechanic,
    MissingResistance,
}

fn enemy_defense(level: u16, base: f64) -> f64 {
    (base * (99.0 + f64::from(level)) / 100.0).floor()
}

fn defense_modifier(input: &HitInput, base: f64) -> f64 {
    let attacker = 800.0 + 8.0 * f64::from(input.character_level);
    let enemy = enemy_defense(input.enemy_level, base)
        * (1.0 - input.def_ignore).max(0.0)
        * (1.0 - input.def_reduction).max(0.0);
    attacker / (attacker + enemy)
}

fn resistance_modifier(base: f64, reduction: f64) -> f64 {
    if base <= 0.0 {
        1.0 - (base - reduction / 2.0)
    } else if reduction > base {
        1.0 + (reduction - base) / 2.0
    } else {
        1.0 - (base - reduction)
    }
}

fn base_damage(stat: f64, skill: f64, bonuses: f64, defense: f64, resistance: f64) -> f64 {
    stat * skill * bonuses * defense * resistance
}

/// Returns unrounded damage. Only the expected value caps crit rate at 100%.
pub fn hit(input: &HitInput) -> Result<HitDamage, HitError> {
    let enemy_base_def = input.enemy_base_def.unwrap_or(800.0);
    if ![
        enemy_base_def,
        input.scaling_stat,
        input.skill_multiplier,
        input.skill_bonus,
        input.specific_skill_bonus,
        input.elemental_bonus,
        input.deepen,
        input.special_multiplier,
        input.total_damage,
        input.endgame_total_damage,
        input.def_ignore,
        input.def_reduction,
        input.enemy_resistance,
        input.resistance_reduction,
        input.resistance_ignore,
        input.crit_rate,
        input.crit_damage,
    ]
    .into_iter()
    .all(f64::is_finite)
    {
        return Err(HitError::NonFiniteInput);
    }

    let bonuses = (1.0 + input.skill_bonus + input.specific_skill_bonus + input.elemental_bonus)
        * (1.0 + input.deepen)
        * (1.0 + input.special_multiplier)
        * (1.0 + input.total_damage)
        * (1.0 + input.endgame_total_damage);
    let defense = defense_modifier(input, enemy_base_def);
    let resistance = resistance_modifier(
        input.enemy_resistance,
        input.resistance_reduction + input.resistance_ignore,
    );
    let non_crit = base_damage(
        input.scaling_stat,
        input.skill_multiplier,
        bonuses,
        defense,
        resistance,
    );
    let crit = non_crit * input.crit_damage;
    let expected = non_crit * (1.0 + input.crit_rate.min(1.0) * (input.crit_damage - 1.0));
    if ![non_crit, crit, expected].into_iter().all(f64::is_finite) {
        return Err(HitError::NonFiniteDamage);
    }
    Ok(HitDamage {
        non_crit,
        crit,
        expected,
        enemy_base_def,
        used_default_enemy_base_def: input.enemy_base_def.is_none(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn enemy_defense_grows_then_rounds_down() {
        for level in 1..=120 {
            assert_eq!(enemy_defense(level, 800.0), f64::from(8 * level + 792));
        }
        assert_eq!(enemy_defense(100, 1600.0), 3184.0);
        assert_eq!(enemy_defense(50, 333.0), 496.0);
        assert_eq!(enemy_defense(90, 0.0), 0.0);
    }
}
