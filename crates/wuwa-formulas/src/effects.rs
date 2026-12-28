// Wuthering Tools by Ryan Benson and contributors (GPL-3.0)
// ryanbenson/wuthering-waves-optimizer@3f0ba84fa68385f545011fa40c25f399db400dae
// src/calculator/stats.ts, computeCritOverflowBuffs
// 2026-12-26: Ported whole-step rounding and the post-stack cap to Rust.

//! Resolve a checked scenario entry against candidate builds. The scenario owns timing.
use crate::stats::{BuildStats, build_stats};
use wuwakit_schema::{
    GameDataBundle, SolverEcho, SolverResonator, SolverUnlocks, SolverWeapon, StatKey, StatRoll,
    ValidationCode, ValidationError,
    bundle::{
        effects::{
            Activation, CombatEffect, DamageScope, EffectKind, EffectSource, EffectTarget,
            EffectValue, LockedStacks,
        },
        entities::{Forte, Hit, HitKind, HitScaling, PassiveValue, Resonator, Weapon},
        scenarios::{HitReference, ScenarioHit},
    },
};

fn missing(path: &str) -> ValidationError {
    ValidationError {
        code: ValidationCode::MissingPatchData,
        path: path.into(),
        message: "Missing combat data".into(),
    }
}

/// Selected gear and account state, shared across every hit in a scenario.
#[derive(Clone)]
pub struct Build<'a> {
    state: &'a SolverResonator,
    kit: &'a Resonator,
    stats: BuildStats<'a>,
    weapon: &'a Weapon,
    rank: u8,
    main_echo: Option<u32>,
    main_hits: &'a [Hit],
    main_effects: &'a [CombatEffect],
    sets: [&'a [CombatEffect]; 5],
}

impl<'a> Build<'a> {
    /// Supply checked snapshot records in candidate slot order, main Echo first.
    pub fn new(
        bundle: &'a GameDataBundle,
        state: &'a SolverResonator,
        weapon: &SolverWeapon,
        echoes: &[&SolverEcho],
    ) -> Result<Self, ValidationError> {
        let stats = build_stats(bundle, state, weapon, echoes)?;
        let e = &bundle.entities;
        let kit = e
            .resonators
            .iter()
            .find(|r| r.id == state.resonator_id)
            .ok_or_else(|| missing("resonator.resonatorId"))?;
        let rank = weapon.rank;
        let weapon = e
            .weapons
            .iter()
            .find(|w| w.id == weapon.weapon_id)
            .ok_or_else(|| missing("weapon.weaponId"))?;
        let (main_hits, main_effects) = if let Some(main) = echoes.first() {
            let echo = e
                .echoes
                .iter()
                .find(|x| x.id == main.echo_id)
                .ok_or_else(|| missing("echoes[0].echoId"))?;
            (
                echo.hits_by_rarity
                    .get(&main.rarity)
                    .map_or(&[][..], Vec::as_slice),
                echo.entity.effects.as_slice(),
            )
        } else {
            (&[][..], &[][..])
        };
        let mut sets = [&[][..]; 5];
        for (slot, set) in sets.iter_mut().zip(stats.sonatas()) {
            *slot = &e
                .sonatas
                .iter()
                .find(|s| s.id == set.id)
                .ok_or_else(|| missing("sonata.id"))?
                .entity
                .effects;
        }
        Ok(Self {
            state,
            kit,
            stats,
            weapon,
            rank,
            main_echo: echoes.first().map(|e| e.echo_id),
            main_hits,
            main_effects,
            sets,
        })
    }

    pub fn resonator_id(&self) -> u32 {
        self.kit.id
    }

    /// Character sheet with own default effects, independent of temporary hit windows.
    pub fn final_stats(&self) -> Result<BuildStats<'a>, ValidationError> {
        let mut stats = self.stats;
        for (effect, enabled) in self.effects() {
            let EffectKind::StatBonus { stat, amount } = effect.effect else {
                continue;
            };
            if !enabled || effect.target == EffectTarget::Incoming {
                continue;
            }
            let stacks = match effect.activation {
                Activation::Always {} => 1,
                Activation::Conditional { default_stacks, .. } => default_stacks,
            };
            if stacks > 0 {
                let passive = self
                    .rank
                    .checked_sub(1)
                    .and_then(|i| self.weapon.passive_values_by_rank.get(usize::from(i)));
                stats.stats += StatRoll {
                    key: stat,
                    value: effect_amount(
                        amount,
                        passive.map(Vec::as_slice),
                        clamp(effect, Some(self.state.resonance_chain), stacks),
                    )?,
                };
            }
        }
        Ok(stats)
    }

    fn effects(&self) -> impl Iterator<Item = (&'a CombatEffect, bool)> + '_ {
        let kit = self.kit.entity.effects.iter().map(|e| {
            let unlocked = match e.source {
                EffectSource::ResonanceChain { node } => node <= self.state.resonance_chain,
                EffectSource::InherentSkill { node } => {
                    self.state.inherent_skills[usize::from(node) - 1]
                }
                _ => true,
            };
            (e, unlocked)
        });
        let gear = self
            .weapon
            .entity
            .effects
            .iter()
            .chain(self.main_effects)
            .map(|e| (e, true));
        let sets = self
            .stats
            .sonatas()
            .zip(self.sets)
            .flat_map(|(set, effects)| {
                effects.iter().map(move |e| {
                    (
                        e,
                        matches!(e.source,EffectSource::Sonata{pieces} if set.reached(pieces)),
                    )
                })
            });
        kit.chain(gear).chain(sets)
    }

    fn hit(
        &self,
        row: &'a Hit,
        count: u32,
        damage_reduction: f64,
    ) -> Result<ResolvedHit<'a>, ValidationError> {
        let f = &self.state.forte;
        let level = match row.forte {
            None => 1,
            Some(Forte::Normal) => f.normal,
            Some(Forte::Skill) => f.skill,
            Some(Forte::Liberation) => f.liberation,
            Some(Forte::Circuit) => f.circuit,
            Some(Forte::Intro) => f.intro,
        };
        let scaling = row
            .levels
            .get(usize::from(
                level
                    .checked_sub(1)
                    .ok_or_else(|| missing("resonator.forte"))?,
            ))
            .ok_or_else(|| missing("hit.levels"))?;
        Ok(ResolvedHit {
            resonator_id: self.kit.id,
            character_level: self.state.level,
            row,
            scaling,
            count,
            stats: self.stats,
            damage_reduction,
            damage_bonus: 0.,
            multiplier_increase: 0.,
            deepen: 0.,
            def_ignore: 0.,
        })
    }
}

/// Bonuses and reductions are fractions. Apply multiplier increase to the row's
/// multiplier and damage reduction to the extra hit only.
#[derive(Clone, Copy, Debug)]
pub struct ResolvedHit<'a> {
    pub resonator_id: u32,
    pub character_level: u8,
    pub row: &'a Hit,
    pub scaling: &'a HitScaling,
    pub count: u32,
    pub stats: BuildStats<'a>,
    pub damage_bonus: f64,
    pub multiplier_increase: f64,
    pub deepen: f64,
    pub def_ignore: f64,
    pub damage_reduction: f64,
}

pub use wuwakit_schema::EffectSkip as Skip;

#[derive(Debug)]
pub enum Event<'a, 'h> {
    Extra(&'h ResolvedHit<'a>),
    Skipped {
        provider: u32,
        effect: &'a CombatEffect,
        reason: Skip,
    },
}

#[derive(Clone, Copy)]
struct Buff<'a> {
    provider: u32,
    effect: &'a CombatEffect,
    stacks: u16,
    locked: Option<LockedStacks>,
    weapon: Option<&'a Weapon>,
    rank: Option<u8>,
}

enum PlannedRow<'a> {
    Resonator(&'a Hit),
    MainEcho(u32, usize),
}

/// Resolve IDs once per scenario entry, before iterating candidate builds.
pub struct EffectPlan<'a> {
    dealer: u32,
    hit: PlannedRow<'a>,
    count: u32,
    listed_teammates: bool,
    unlocks: &'a [SolverUnlocks],
    buffs: Vec<Buff<'a>>,
}

impl<'a> EffectPlan<'a> {
    /// Members without a build contribute only the buffs explicitly listed by the scenario.
    pub fn new(
        bundle: &'a GameDataBundle,
        team: &[u32],
        entry: &ScenarioHit,
    ) -> Result<Self, ValidationError> {
        let e = &bundle.entities;
        let mut buffs = Vec::with_capacity(entry.active_buffs.len());
        for b in &entry.active_buffs {
            let provider = b.provider_resonator_id;
            if !team.contains(&provider) {
                return Err(missing("activeBuffs.providerResonatorId"));
            }
            let mut sources = e
                .resonators
                .iter()
                .filter(|r| r.id == provider)
                .map(|r| (&r.entity, None))
                .chain(e.weapons.iter().map(|w| (&w.entity, Some(w))))
                .chain(e.sonatas.iter().map(|s| (&s.entity, None)))
                .chain(e.echoes.iter().map(|x| (&x.entity, None)));
            let (effect, weapon) = sources
                .find_map(|(entity, w)| {
                    entity
                        .effects
                        .iter()
                        .find(|x| x.id == b.effect_id)
                        .map(|x| (x, w))
                })
                .ok_or_else(|| missing("activeBuffs.effectId"))?;
            buffs.push(Buff {
                provider,
                effect,
                weapon,
                rank: b.provider_weapon_rank,
                stacks: b.stacks,
                locked: b.without_inherent_skill,
            });
        }
        Ok(Self {
            listed_teammates: false,
            unlocks: &[],
            dealer: entry.resonator_id,
            hit: match entry.hit {
                HitReference::Resonator { hit_id } => PlannedRow::Resonator(
                    e.resonators
                        .iter()
                        .find(|r| r.id == entry.resonator_id)
                        .and_then(|r| r.hits.iter().find(|h| h.id == hit_id))
                        .ok_or_else(|| missing("scenario.hit"))?,
                ),
                HitReference::MainEcho { echo_id, index } => {
                    PlannedRow::MainEcho(echo_id, index as usize)
                }
            },
            count: entry.count,
            buffs,
        })
    }

    /// Emits one group per triggered extra hit and reports skipped effects.
    /// Passing |_| {} keeps the search path allocation-free.
    pub fn resolve(
        &self,
        builds: &[Build<'a>],
        mut report: impl FnMut(Event<'a, '_>),
    ) -> Result<ResolvedHit<'a>, ValidationError> {
        self.resolve_entry(builds, &mut report)?
            .ok_or_else(|| missing("scenario.hit"))
    }

    pub(crate) fn set_listed_teammates(&mut self, listed: bool) {
        self.listed_teammates = listed;
    }

    pub(crate) fn set_unlocks(&mut self, unlocks: &'a [SolverUnlocks]) {
        self.unlocks = unlocks;
    }

    fn chain(&self, build: Option<&Build<'a>>, id: u32) -> Option<u8> {
        match build {
            Some(b) => Some(b.state.resonance_chain),
            None => {
                self.unlocks
                    .iter()
                    .find(|u| u.resonator_id == id)?
                    .resonance_chain
            }
        }
    }

    fn inherent(&self, build: Option<&Build<'a>>, id: u32) -> Option<[bool; 2]> {
        match build {
            Some(b) => Some(b.state.inherent_skills),
            None => {
                self.unlocks
                    .iter()
                    .find(|u| u.resonator_id == id)?
                    .inherent_skills
            }
        }
    }

    pub(crate) fn resolve_entry(
        &self,
        builds: &[Build<'a>],
        mut report: impl FnMut(Event<'a, '_>),
    ) -> Result<Option<ResolvedHit<'a>>, ValidationError> {
        let Some(dealer) = builds.iter().find(|p| p.kit.id == self.dealer) else {
            // A missing dealer can still trigger another member's coordinated attack.
            if self.listed_teammates {
                self.apply(builds, None, true, &mut report)?;
            }
            return Ok(None);
        };
        let row = match self.hit {
            PlannedRow::Resonator(row) => Some(row),
            PlannedRow::MainEcho(id, index) if dealer.main_echo == Some(id) => {
                dealer.main_hits.get(index)
            }
            PlannedRow::MainEcho(..) => None,
        };
        // Without the scenario's Echo there is no cast, so nothing it triggers either.
        let Some(row) = row else { return Ok(None) };
        let mut main = dealer.hit(row, self.count, 0.)?;
        self.apply(builds, Some(&mut main), true, &mut report)?;
        Ok(Some(main))
    }

    fn effects<'b>(
        &'b self,
        builds: &'b [Build<'a>],
        recipient: u32,
    ) -> impl Iterator<Item = (Buff<'a>, Option<&'b Build<'a>>, bool)> + 'b {
        let explicit = self.buffs.iter().map(move |b| {
            let provider = builds.iter().find(|p| p.kit.id == b.provider);
            let mut b = *b;
            if let Some(l) = b.locked
                && self
                    .inherent(provider, b.provider)
                    .is_some_and(|s| !s[usize::from(l.node) - 1])
            {
                b.stacks = l.stacks;
            }
            if self.listed_teammates
                && b.provider != recipient
                && !matches!(b.effect.effect, EffectKind::ExtraHits { .. })
            {
                // Gear counts as listed. Chain nodes need a teammate that unlocked them.
                let present = match b.effect.source {
                    EffectSource::ResonanceChain { node } => {
                        self.chain(provider, b.provider).is_some_and(|n| node <= n)
                    }
                    EffectSource::InherentSkill { node } => self
                        .inherent(provider, b.provider)
                        .is_none_or(|s| s[usize::from(node) - 1]),
                    _ => true,
                };
                return (b, provider, present);
            }
            let present = provider.map_or(
                !matches!(b.effect.source, EffectSource::ResonanceChain { .. }),
                |p| {
                    p.effects()
                        .any(|(e, enabled)| enabled && e.id == b.effect.id)
                },
            );
            (b, provider, present)
        });
        let defaults = builds
            .iter()
            .filter(move |p| !self.listed_teammates || p.kit.id == recipient)
            .flat_map(move |p| {
                p.effects().filter_map(move |(effect, present)| {
                    let stacks = match effect.activation {
                        Activation::Always {} => 1,
                        Activation::Conditional { default_stacks, .. } => {
                            if self
                                .buffs
                                .iter()
                                .any(|b| b.provider == p.kit.id && b.effect.id == effect.id)
                            {
                                return None;
                            }
                            default_stacks
                        }
                    };
                    let buff = Buff {
                        provider: p.kit.id,
                        effect,
                        stacks,
                        locked: None,
                        weapon: Some(p.weapon),
                        rank: Some(p.rank),
                    };
                    Some((buff, Some(p), present))
                })
            });
        explicit.chain(defaults)
    }

    fn apply(
        &self,
        builds: &[Build<'a>],
        mut hit: Option<&mut ResolvedHit<'a>>,
        primary: bool,
        report: &mut impl FnMut(Event<'a, '_>),
    ) -> Result<(), ValidationError> {
        let mut overflow = false;
        let recipient = hit.as_ref().map_or(self.dealer, |h| h.resonator_id);
        let targets = |b: Buff<'_>| match b.effect.target {
            EffectTarget::Wearer => b.provider == recipient,
            EffectTarget::Incoming => b.provider != self.dealer && self.dealer == recipient,
            EffectTarget::Team => true,
            EffectTarget::Active => self.dealer == recipient,
        };
        for (buff, provider, present) in self.effects(builds, recipient) {
            let Buff {
                provider: id,
                effect: e,
                stacks: requested,
                weapon,
                rank,
                ..
            } = buff;
            let skip = |reason| Event::Skipped {
                provider: id,
                effect: e,
                reason,
            };
            if hit.is_none() && !matches!(e.effect, EffectKind::ExtraHits { .. }) {
                continue;
            }
            let target = targets(buff);
            if !present || !target || requested == 0 {
                if primary {
                    report(skip(if !present {
                        Skip::MissingSource
                    } else if matches!(e.effect, EffectKind::Unsupported { .. }) {
                        Skip::Unsupported
                    } else if !target {
                        Skip::WrongTarget
                    } else {
                        Skip::Inactive
                    }));
                }
                continue;
            }
            if matches!(e.effect, EffectKind::CritOverflow { .. }) {
                overflow = true;
                continue;
            }
            let stacks = clamp(e, self.chain(provider, id), requested);
            if let EffectKind::ExtraHits {
                hit_id,
                count,
                damage_reduction_pct,
            } = e.effect
            {
                if !primary {
                    continue;
                }
                let Some(p) = provider else {
                    report(skip(Skip::MissingProviderBuild));
                    continue;
                };
                let rows = if matches!(e.source, EffectSource::MainSlot {}) {
                    p.main_hits
                } else {
                    &p.kit.hits
                };
                let row = rows
                    .iter()
                    .find(|h| h.id == hit_id)
                    .ok_or_else(|| missing("extraHits.hitId"))?;
                let count =
                    count
                        .checked_mul(u32::from(stacks))
                        .ok_or_else(|| ValidationError {
                            code: ValidationCode::InvalidField,
                            path: "extraHits.count".into(),
                            message: "Extra hit count overflow".into(),
                        })?;
                let mut extra = p.hit(row, count, damage_reduction_pct / 100.)?;
                self.apply(builds, Some(&mut extra), false, report)?;
                report(Event::Extra(&extra));
                continue;
            }
            let equipped = provider.map(|p| p.rank);
            let rank = if self.listed_teammates && id != recipient {
                rank.or(equipped)
            } else {
                equipped.or(rank)
            };
            let passive = weapon
                .zip(rank)
                .and_then(|(w, r)| w.passive_values_by_rank.get(usize::from(r.checked_sub(1)?)));
            if let Some(hit) = hit.as_deref_mut()
                && let Some(reason) = hit.modify(e, stacks, passive.map(Vec::as_slice))?
                && primary
            {
                report(skip(reason));
            }
        }
        // Overflow sees the final rate, even when the last source is a teammate.
        let Some(hit) = hit else { return Ok(()) };
        if !overflow {
            return Ok(());
        }
        for (buff, provider, present) in self.effects(builds, recipient) {
            let e = buff.effect;
            if let EffectKind::CritOverflow {
                threshold_pct,
                step_pct,
                crit_dmg_per_step_pct,
                cap_pct,
            } = e.effect
                && present
                && buff.stacks > 0
                && targets(buff)
            {
                let steps = ((hit.stats.stats[StatKey::CritRate] * 100. - threshold_pct).max(0.)
                    / step_pct
                    // An exact 120% can add up to 119.999…%.
                    + 1e-9)
                    .floor();
                hit.stats.stats[StatKey::CritDmg] += (steps
                    * crit_dmg_per_step_pct
                    * f64::from(clamp(e, self.chain(provider, buff.provider), buff.stacks)))
                .min(cap_pct)
                    / 100.;
            }
        }
        Ok(())
    }
}

fn clamp(e: &CombatEffect, chain: Option<u8>, requested: u16) -> u16 {
    let limit = e
        .max_stacks_by_node
        .iter()
        .flatten()
        .filter(|l| chain.is_some_and(|n| l.node <= n))
        .map(|l| l.max_stacks)
        .max()
        .unwrap_or(e.max_stacks);
    requested.min(limit)
}

fn effect_amount(
    value: EffectValue,
    passive: Option<&[PassiveValue]>,
    stacks: u16,
) -> Result<f64, ValidationError> {
    let value = match value {
        EffectValue::Fixed { value } => value,
        EffectValue::Passive { index } => {
            passive
                .and_then(|values| values.get(usize::from(index)))
                .ok_or_else(|| missing("weapon.passiveValuesByRank"))?
                .value
        }
    };
    Ok(value * f64::from(stacks))
}

impl ResolvedHit<'_> {
    fn modify(
        &mut self,
        e: &CombatEffect,
        stacks: u16,
        passive: Option<&[PassiveValue]>,
    ) -> Result<Option<Skip>, ValidationError> {
        let amount = |value| effect_amount(value, passive, stacks);
        let stacks = f64::from(stacks);
        let row = self.row;
        let applies = |scope: &DamageScope| match scope {
            DamageScope::All {} => matches!(row.kind, HitKind::Damage { .. }),
            DamageScope::Category { category } => {
                matches!(row.kind,HitKind::Damage{category:c,..} if c==*category)
            }
            DamageScope::Hits { hit_ids } => hit_ids.contains(&row.id),
            DamageScope::Coordinated {} => row.coordinated == Some(true),
        };
        match &e.effect {
            EffectKind::StatBonus { stat, amount: v } => {
                self.stats.stats += StatRoll {
                    key: *stat,
                    value: amount(*v)?,
                }
            }
            EffectKind::DamageBonus { scope, amount_pct } if applies(scope) => {
                self.damage_bonus += amount(*amount_pct)? / 100.
            }
            EffectKind::Deepen { scope, amount_pct } if applies(scope) => {
                self.deepen += amount(*amount_pct)? / 100.
            }
            EffectKind::DefIgnore { scope, amount_pct } if applies(scope) => {
                self.def_ignore += amount(*amount_pct)? / 100.
            }
            EffectKind::MultiplierIncrease {
                hit_ids,
                amount_pct,
            } if hit_ids.contains(&self.row.id) => {
                self.multiplier_increase += amount_pct * stacks / 100.
            }
            EffectKind::CritDmg {
                hit_ids,
                amount_pct,
            } if hit_ids.contains(&self.row.id) => {
                self.stats.stats[StatKey::CritDmg] += amount_pct * stacks / 100.
            }
            EffectKind::Unsupported { .. } => return Ok(Some(Skip::Unsupported)),
            EffectKind::CritOverflow { .. } | EffectKind::ExtraHits { .. } => {}
            _ => return Ok(Some(Skip::WrongScope)),
        }
        Ok(None)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct UnsupportedResonator(pub u32);

/// Call before planning a scenario. Missing references within a supported
/// scenario remain validation errors.
pub fn resonator_default(
    bundle: &GameDataBundle,
    id: u32,
) -> Result<&wuwakit_schema::bundle::resonator_defaults::ResonatorDefault, UnsupportedResonator> {
    bundle
        .resonator_defaults
        .iter()
        .find(|d| d.resonator_id == id)
        .ok_or(UnsupportedResonator(id))
}

impl ResolvedHit<'_> {
    /// Damage for one occurrence. The scenario sums `count` occurrences separately.
    pub fn damage(
        &self,
        enemy: &wuwakit_schema::bundle::combat_constants::Enemy,
    ) -> Result<crate::HitDamage, crate::HitError> {
        use StatKey::*;
        use wuwakit_schema::bundle::entities::{DamageCategory as Category, Element, ScalingStat};
        let HitKind::Damage { category, element } = self.row.kind else {
            return Err(crate::HitError::NotDamage);
        };
        let stats = self.stats.stats;
        let stat = match self.row.scaling_stat {
            ScalingStat::Atk => self.stats.atk(),
            ScalingStat::Def => self.stats.def(),
            ScalingStat::Hp => self.stats.hp(),
            ScalingStat::EnergyRegen => stats[EnergyRegen],
        };
        let skill_bonus = match category {
            Category::Basic => stats[BasicDmg],
            Category::Heavy => stats[HeavyDmg],
            Category::Skill => stats[SkillDmg],
            Category::Liberation => stats[LiberationDmg],
            Category::Intro | Category::Outro | Category::Echo | Category::Hack => 0.,
            Category::TuneRupture | Category::TuneConcord => {
                return Err(crate::HitError::RequiresMechanic);
            }
        };
        let elemental_bonus = stats[match element {
            Element::Glacio => GlacioDmg,
            Element::Fusion => FusionDmg,
            Element::Electro => ElectroDmg,
            Element::Aero => AeroDmg,
            Element::Spectro => SpectroDmg,
            Element::Havoc => HavocDmg,
        }];
        let multiplier = self.scaling.multiplier_pct / 100. * (1. + self.multiplier_increase);
        crate::hit(&crate::HitInput {
            character_level: self.character_level.into(),
            enemy_level: enemy.level,
            enemy_base_def: enemy.enemy_base_def,
            scaling_stat: stat * multiplier + self.scaling.flat_points,
            skill_multiplier: 1. - self.damage_reduction,
            skill_bonus,
            specific_skill_bonus: self.damage_bonus,
            elemental_bonus,
            deepen: self.deepen,
            special_multiplier: 0.,
            total_damage: 0.,
            endgame_total_damage: 0.,
            def_ignore: self.def_ignore,
            def_reduction: 0.,
            enemy_resistance: enemy
                .resistances_pct
                .get(&element)
                .ok_or(crate::HitError::MissingResistance)?
                / 100.,
            resistance_reduction: 0.,
            resistance_ignore: 0.,
            crit_rate: stats[CritRate],
            crit_damage: stats[CritDmg],
        })
    }
}
