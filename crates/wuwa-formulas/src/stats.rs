//! Unconditional stats for one candidate build, before combat effects.

use std::ops::{AddAssign, Index, IndexMut, SubAssign};
use wuwakit_schema::{
    GameDataBundle, SolverEcho, SolverResonator, SolverWeapon, StatKey,
    StatKey::*,
    StatRoll, ValidationCode, ValidationError,
    bundle::entities::{Element, Resonator, Sonata, Weapon},
};

/// Damage bonus stat matching a hit's element.
pub fn element_damage_key(element: Element) -> StatKey {
    match element {
        Element::Glacio => GlacioDmg,
        Element::Fusion => FusionDmg,
        Element::Electro => ElectroDmg,
        Element::Aero => AeroDmg,
        Element::Spectro => SpectroDmg,
        Element::Havoc => HavocDmg,
    }
}

/// Flat points or fractions (8.6% is 0.086). Crit DMG and ER include their base multipliers.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Stats([f64; HavocDmg as usize + 1]);

impl Index<StatKey> for Stats {
    type Output = f64;

    fn index(&self, key: StatKey) -> &f64 {
        &self.0[key as usize]
    }
}

impl IndexMut<StatKey> for Stats {
    fn index_mut(&mut self, key: StatKey) -> &mut f64 {
        &mut self.0[key as usize]
    }
}

impl AddAssign<StatRoll> for Stats {
    fn add_assign(&mut self, roll: StatRoll) {
        self[roll.key] += roll.multiplier();
    }
}

impl AddAssign for Stats {
    fn add_assign(&mut self, rhs: Self) {
        for (value, delta) in self.0.iter_mut().zip(rhs.0) {
            *value += delta;
        }
    }
}

impl SubAssign for Stats {
    fn sub_assign(&mut self, rhs: Self) {
        for (value, delta) in self.0.iter_mut().zip(rhs.0) {
            *value -= delta;
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct SonataCount<'a> {
    pub id: u16,
    pub pieces: u8,
    pub(crate) sonata: &'a Sonata,
}

impl SonataCount<'_> {
    pub fn reached(&self, threshold: u8) -> bool {
        threshold <= self.pieces && self.sonata.piece_thresholds.contains(&threshold)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct BuildStats<'a> {
    pub stats: Stats,
    base_atk: f64,
    base_hp: f64,
    base_def: f64,
    sets: [Option<SonataCount<'a>>; 5],
}

impl<'a> BuildStats<'a> {
    pub fn atk(&self) -> f64 {
        self.base_atk * (1. + self.stats[AtkPct]) + self.stats[AtkFlat]
    }

    pub fn hp(&self) -> f64 {
        self.base_hp * (1. + self.stats[HpPct]) + self.stats[HpFlat]
    }

    pub fn def(&self) -> f64 {
        self.base_def * (1. + self.stats[DefPct]) + self.stats[DefFlat]
    }

    pub fn sonatas(&self) -> impl Iterator<Item = &SonataCount<'a>> {
        self.sets.iter().flatten()
    }
}

fn missing(path: &str) -> ValidationError {
    ValidationError {
        code: ValidationCode::MissingPatchData,
        path: path.into(),
        message: "No matching patch row for this build".into(),
    }
}

/// Pass selected records from a checked SolverSnapshot. Ownership and the main
/// slot do not affect these stats. Search enforces instance and cost constraints.
pub fn build_stats<'a>(
    bundle: &'a GameDataBundle,
    resonator: &SolverResonator,
    weapon: &SolverWeapon,
    echoes: &[&SolverEcho],
) -> Result<BuildStats<'a>, ValidationError> {
    resolve(bundle, resonator, weapon, echoes).map(|(stats, _, _)| stats)
}

pub(crate) fn resolve<'a>(
    bundle: &'a GameDataBundle,
    resonator: &SolverResonator,
    weapon: &SolverWeapon,
    echoes: &[&SolverEcho],
) -> Result<(BuildStats<'a>, &'a Resonator, &'a Weapon), ValidationError> {
    if echoes.len() > 5 {
        return Err(ValidationError {
            code: ValidationCode::InvalidSlot,
            path: "echoes".into(),
            message: "A build has at most five Echoes".into(),
        });
    }
    let entities = &bundle.entities;
    let kit = entities
        .resonators
        .iter()
        .find(|r| r.id == resonator.resonator_id)
        .ok_or_else(|| missing("resonator.resonatorId"))?;
    let base = kit
        .levels
        .iter()
        .find(|l| l.level == resonator.level && l.ascension == resonator.ascension)
        .ok_or_else(|| missing("resonator.levels"))?;
    let weapon_data = entities
        .weapons
        .iter()
        .find(|w| w.id == weapon.weapon_id)
        .ok_or_else(|| missing("weapon.weaponId"))?;
    if weapon_data.weapon_type != kit.weapon_type {
        return Err(ValidationError {
            code: ValidationCode::WrongWeaponType,
            path: "weapon.weaponId".into(),
            message: "This Resonator cannot equip this weapon type".into(),
        });
    }
    let weapon_level = weapon_data
        .levels
        .iter()
        .find(|l| l.level == weapon.level && l.ascension == weapon.ascension)
        .ok_or_else(|| missing("weapon.levels"))?;

    let mut stats = Stats::default();
    stats[CritRate] = base.crit_rate_pct / 100.;
    stats[CritDmg] = base.crit_dmg_pct / 100.;
    stats[EnergyRegen] = base.energy_regen_pct / 100.;
    stats += weapon_level.secondary_stat;
    for (unlocked, node) in resonator.minor_nodes.into_iter().zip(kit.minor_nodes) {
        if unlocked {
            stats += node;
        }
    }

    let mut sets: [Option<SonataCount>; 5] = [None; 5];
    for (i, echo) in echoes.iter().enumerate() {
        let row = bundle
            .echo_tables
            .main_stats
            .iter()
            .find(|m| m.cost == echo.cost && m.rarity_stars == echo.rarity && m.level == echo.level)
            .ok_or_else(|| missing(&format!("echoes[{i}].mainStats")))?;
        stats += *row
            .variable
            .iter()
            .find(|roll| roll.key == echo.main_stat.key)
            .ok_or_else(|| missing(&format!("echoes[{i}].mainStat")))?;
        stats += row.fixed;
        for &roll in &echo.substats {
            stats += roll;
        }

        // Phantom skins share the base MonsterId. Only the set count deduplicates.
        let id = echo.sonata_id;
        if echoes[..i]
            .iter()
            .any(|e| e.sonata_id == id && e.echo_id == echo.echo_id)
        {
            continue;
        }
        if let Some(set) = sets.iter_mut().flatten().find(|s| s.id == id) {
            set.pieces += 1;
        } else {
            let sonata = entities
                .sonatas
                .iter()
                .find(|s| s.id == id)
                .ok_or_else(|| missing(&format!("echoes[{i}].sonataId")))?;
            sets[i] = Some(SonataCount {
                id,
                pieces: 1,
                sonata,
            });
        }
    }
    Ok((
        BuildStats {
            stats,
            // The game cuts each base to a whole number first, see
            // docs/backend/game-data.md "Base stats".
            base_atk: base.base_atk_points.floor() + weapon_level.base_atk_points.floor(),
            base_hp: base.base_hp_points.floor(),
            base_def: base.base_def_points.floor(),
            sets,
        },
        kit,
        weapon_data,
    ))
}
