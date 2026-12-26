// Wuthering Tools by Ryan Benson and contributors (GPL-3.0)
// ryanbenson/wuthering-waves-optimizer@3f0ba84fa68385f545011fa40c25f399db400dae
// packages/formulas/src/index.ts and src/calculator/attacks.ts:1134-1176
// 2026-12-26: Ported single casts and hits with strict bundle lookups and verification.

use super::{HitDamage, HitError, HitInput, hit};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verification {
    Verified,
    Unverified,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Outcome<T> {
    pub value: T,
    pub verification: Verification,
}

impl<T> Outcome<T> {
    /// A scenario is verified only if every contributing effect has a recorded hit.
    pub fn scenario(value: T, effects: impl IntoIterator<Item = Verification>) -> Self {
        let verification = effects
            .into_iter()
            .reduce(|a, b| match (a, b) {
                (Verification::Verified, Verification::Verified) => Verification::Verified,
                _ => Verification::Unverified,
            })
            .unwrap_or(Verification::Unverified);
        Self {
            value,
            verification,
        }
    }
}

fn validate(values: &[f64]) -> Result<(), HitError> {
    for &value in values {
        if !value.is_finite() {
            return Err(HitError::NonFiniteInput);
        }
        if value < 0. {
            return Err(HitError::NegativeInput);
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Copy)]
pub enum Support {
    Healing { special_bonus: f64 },
    Shield,
}

/// One cast. Supply final ATK, max HP or DEF and fractional bonuses.
#[derive(Debug, Clone, Copy)]
pub struct SupportInput {
    pub scaling_stat: f64,
    pub flat: f64,
    pub multiplier: f64,
    pub talent_add: f64,
    pub talent_bonus: f64,
    /// Sum of general and skill-specific healing or shield bonuses.
    pub bonus: f64,
}

/// WT 658–726, 763–817. Only healing scales the flat part with talent buffs.
pub fn support(input: &SupportInput, kind: Support) -> Result<Outcome<f64>, HitError> {
    let i = input;
    validate(&[
        i.scaling_stat,
        i.flat,
        i.multiplier,
        i.talent_add,
        i.talent_bonus,
        i.bonus,
    ])?;
    let scaled = i.scaling_stat * (i.multiplier + i.talent_add);
    let base = match kind {
        Support::Healing { special_bonus } => {
            validate(&[special_bonus])?;
            (scaled + i.flat) * (1. + i.talent_bonus) * (1. + special_bonus)
        }
        Support::Shield => scaled * (1. + i.talent_bonus) + i.flat,
    };
    let value = base * (1. + i.bonus);
    if !value.is_finite() {
        return Err(HitError::NonFiniteDamage);
    }
    Ok(Outcome {
        value,
        verification: Verification::Unverified,
    })
}

#[derive(Debug, Clone, Copy)]
pub enum Status {
    SpectroFrazzle,
    AeroErosion,
    FusionBurst,
    GlacioChafe,
    ElectroFlare { rage: Option<u8> },
}

#[derive(Debug, Clone, Copy)]
pub struct TuneInput {
    /// Full hit multiplier (16 for 1600%).
    pub amp: f64,
    /// CombatConstants.tune_break_multipliers.get(&class).copied()
    pub class_multiplier: Option<f64>,
    pub boost: f64,
    pub bonus: f64,
    /// Includes matching enemy vulnerability.
    pub special: f64,
    pub resistance_ignore: f64,
}

#[derive(Debug, Clone, Copy)]
pub enum Mechanic<'a> {
    TuneBreak {
        tune: TuneInput,
        def_ignore: f64,
    },
    TuneConcord(TuneInput),
    Stacked {
        status: Status,
        /// The matching CombatTable.multiplier_pct_by_stacks, in percent.
        table: &'a HashMap<u8, f64>,
        stacks: u8,
        amplify: f64,
    },
    GlacioBite {
        /// Full Forte multiplier (1.02 for 102%).
        forte: f64,
        amplify: f64,
        special: f64,
        total: f64,
        endgame: f64,
    },
}

/// Fractions as in HitInput. Supply only mechanic-specific crit buffs
/// (rate 0, damage 1 without an enabling effect).
#[derive(Debug, Clone, Copy)]
pub struct DamageInput {
    pub level: u8,
    pub enemy_level: u16,
    pub enemy_base_def: Option<f64>,
    pub enemy_resistance: f64,
    pub resistance_reduction: f64,
    pub def_reduction: f64,
    /// Full multiplier, including kit effects below 100%.
    pub talent_multiplier: f64,
    pub crit_rate: f64,
    pub crit_damage: f64,
}

/// One hit using CombatTable.damage_by_level. Concord uses the Tune Break table.
/// Only shared DEF, RES and crit math comes from a normal hit.
pub fn damage(
    input: &DamageInput,
    kind: Mechanic<'_>,
    levels: &HashMap<u8, f64>,
) -> Result<Outcome<HitDamage>, HitError> {
    let i = input;
    let level = *levels
        .get(&i.level)
        .ok_or(HitError::MissingLevel(i.level))?;
    validate(&[
        level,
        i.enemy_base_def.unwrap_or_default(),
        i.resistance_reduction,
        i.def_reduction,
        i.talent_multiplier,
        i.crit_rate,
        i.crit_damage,
    ])?;
    if !i.enemy_resistance.is_finite() {
        return Err(HitError::NonFiniteInput);
    }
    let mut factors = HitInput {
        character_level: i.level.into(),
        enemy_level: i.enemy_level,
        enemy_base_def: i.enemy_base_def,
        enemy_resistance: i.enemy_resistance,
        resistance_reduction: i.resistance_reduction,
        def_reduction: i.def_reduction,
        crit_rate: i.crit_rate,
        crit_damage: i.crit_damage,
        scaling_stat: level,
        skill_multiplier: i.talent_multiplier,
        skill_bonus: 0.,
        specific_skill_bonus: 0.,
        elemental_bonus: 0.,
        deepen: 0.,
        special_multiplier: 0.,
        total_damage: 0.,
        endgame_total_damage: 0.,
        def_ignore: 0.,
        resistance_ignore: 0.,
    };
    match kind {
        // WT 1182–1215, 1293–1303. Tune bonus and boost, no Deepen.
        Mechanic::TuneBreak { tune, .. } | Mechanic::TuneConcord(tune) => {
            let class = tune.class_multiplier.ok_or(HitError::MissingClass)?;
            let ignore = if let Mechanic::TuneBreak { def_ignore, .. } = kind {
                def_ignore
            } else {
                1.
            };
            validate(&[
                class,
                ignore,
                tune.amp,
                tune.boost,
                tune.bonus,
                tune.special,
                tune.resistance_ignore,
            ])?;
            factors.def_ignore = ignore;
            factors.resistance_ignore = tune.resistance_ignore;
            factors.skill_multiplier *= tune.amp * class * (1. + tune.boost);
            factors.skill_bonus = tune.bonus;
            factors.special_multiplier = tune.special;
        }
        // WT 870–889, 1526–1547. Reduction only, no ignore or ordinary DMG bonus.
        Mechanic::Stacked {
            status,
            table,
            stacks,
            amplify,
        } => {
            validate(&[amplify])?;
            let motion = |count| {
                let pct = *table.get(&count).ok_or(HitError::MissingStacks(count))?;
                validate(&[pct])?;
                Ok(pct / 100.)
            };
            let mut multiplier = motion(stacks)?;
            if let Status::ElectroFlare { rage: Some(count) } = status {
                multiplier += motion(count)?;
            }
            factors.skill_multiplier *= multiplier;
            factors.deepen = amplify;
        }
        // WT 1439–1465. Bite takes special and total multipliers but cannot crit.
        Mechanic::GlacioBite {
            forte,
            amplify,
            special,
            total,
            endgame,
        } => {
            validate(&[forte, amplify, special, total, endgame])?;
            factors.skill_multiplier *= forte;
            factors.deepen = amplify;
            factors.special_multiplier = special;
            factors.total_damage = total;
            factors.endgame_total_damage = endgame;
            factors.crit_rate = 0.;
            factors.crit_damage = 1.;
        }
    }
    if !factors.skill_multiplier.is_finite() {
        return Err(HitError::NonFiniteDamage);
    }
    Ok(Outcome {
        value: hit(&factors)?,
        verification: Verification::Unverified,
    })
}
