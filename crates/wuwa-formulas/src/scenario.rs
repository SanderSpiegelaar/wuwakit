//! Score a single character with listed buffs or a complete team with equipped gear.
use crate::{
    HitError,
    effects::{Build, EffectPlan, Event, ResolvedHit, UnsupportedResonator, resonator_default},
};
use wuwakit_schema::{
    GameDataBundle, ResonatorDamage, ScenarioDamage, ScenarioResult, ScenarioSkill, SkillDamage,
    SkippedEffect, SolverUnlocks, StatKey, ValidationCode, ValidationError,
    bundle::{
        combat_constants::Enemy, entities::HitKind, resonator_defaults::DefaultScore,
        scenarios::Scenario,
    },
};

#[derive(Debug, PartialEq)]
pub enum ScoreError {
    Unsupported(UnsupportedResonator),
    Invalid(ValidationError),
    Hit(HitError),
}

fn invalid(path: &str) -> ScoreError {
    ScoreError::Invalid(ValidationError {
        code: ValidationCode::InvalidField,
        path: path.into(),
        message: "Invalid scenario input".into(),
    })
}

pub struct ScenarioPlan<'a> {
    scenario: &'a Scenario,
    target: u32,
    entries: Vec<EffectPlan<'a>>,
    enemy: Enemy,
    stage: bool,
    team: bool,
    weights: Option<Vec<(StatKey, f64)>>,
}

impl<'a> ScenarioPlan<'a> {
    /// Prepare once per search from a validated bundle. A stage replaces its level, resistances and base DEF.
    pub fn new(
        bundle: &'a GameDataBundle,
        target: u32,
        name: &str,
        stage: Option<&Enemy>,
    ) -> Result<Self, ScoreError> {
        let default = resonator_default(bundle, target).map_err(ScoreError::Unsupported)?;
        let scenario = bundle
            .scenarios
            .iter()
            .find(|s| s.id == name && s.resonator_ids.contains(&target))
            .ok_or_else(|| invalid("scenario.id"))?;
        if !scenario.duration_seconds.is_finite() || scenario.duration_seconds <= 0. {
            return Err(invalid("scenario.durationSeconds"));
        }
        let mut enemy = bundle
            .combat_constants
            .enemies
            .iter()
            .find(|e| e.id == scenario.enemy_id)
            .ok_or_else(|| invalid("scenario.enemyId"))?
            .clone();
        if let Some(stage) = stage {
            if stage.level == 0 {
                return Err(invalid("stage.level"));
            }
            if stage
                .enemy_base_def
                .is_some_and(|def| !(def.is_finite() && def >= 0.))
            {
                return Err(invalid("stage.enemyBaseDef"));
            }
            if stage.resistances_pct.values().any(|r| !r.is_finite()) {
                return Err(invalid("stage.resistancesPct"));
            }
            enemy.level = stage.level;
            enemy.resistances_pct.clone_from(&stage.resistances_pct);
            enemy.enemy_base_def = stage.enemy_base_def;
        }
        let mut entries = Vec::with_capacity(scenario.hits.len());
        for hit in &scenario.hits {
            if !scenario.resonator_ids.contains(&hit.resonator_id) {
                return Err(invalid("scenario.hits.resonatorId"));
            }
            let mut entry = EffectPlan::new(bundle, &scenario.resonator_ids, hit)
                .map_err(ScoreError::Invalid)?;
            entry.set_listed_teammates(true);
            entries.push(entry);
        }
        let weights = match &default.score {
            DefaultScore::OwnDps {} => None,
            DefaultScore::StatWeights { weights } => {
                let mut ordered = Vec::with_capacity(weights.len());
                for (&key, &weight) in weights {
                    if matches!(key, StatKey::AtkPct | StatKey::DefPct | StatKey::HpPct) {
                        return Err(invalid("default.score.weights"));
                    }
                    ordered.push((key, weight));
                }
                ordered.sort_by_key(|(key, _)| *key as usize);
                Some(ordered)
            }
        };
        Ok(Self {
            scenario,
            target,
            entries,
            enemy,
            stage: stage.is_some(),
            team: false,
            weights,
        })
    }

    /// Unlocked nodes of teammates whose gear is unknown. A supplied build takes precedence.
    pub fn with_unlocks(mut self, unlocks: &'a [SolverUnlocks]) -> Self {
        for entry in &mut self.entries {
            entry.set_unlocks(unlocks);
        }
        self
    }

    /// Score total DPS using every provider's actual gear and unlocked nodes.
    pub fn for_team(mut self) -> Self {
        self.team = true;
        self.weights = None;
        for entry in &mut self.entries {
            entry.set_listed_teammates(false);
        }
        self
    }

    /// Rank candidates without allocating chart data.
    pub fn score(&self, builds: &[Build<'a>]) -> Result<f64, ScoreError> {
        self.run(builds, None)
    }

    pub fn evaluate(&self, builds: &[Build<'a>]) -> Result<ScenarioResult, ScoreError> {
        let mut result = ScenarioResult {
            resonator_id: self.target,
            score: 0.,
            team_dps: 0.,
            hits: Vec::new(),
            skills: Vec::new(),
            resonators: Vec::new(),
            missing_builds: Vec::new(),
            skipped_echo_entries: Vec::new(),
            skipped_effects: Vec::new(),
            stage_buffs_not_calculated: self.stage,
            used_default_enemy_base_def: self.enemy.enemy_base_def.is_none(),
        };
        for &id in &self.scenario.resonator_ids {
            if builds.iter().any(|b| b.resonator_id() == id) {
                result.resonators.push(ResonatorDamage {
                    resonator_id: id,
                    damage: 0.,
                    dps: 0.,
                });
            } else {
                result.missing_builds.push(id);
            }
        }
        result.score = self.run(builds, Some(&mut result))?;
        for member in &mut result.resonators {
            member.dps = member.damage / self.scenario.duration_seconds;
            result.team_dps += member.dps;
        }
        finite(result.team_dps)?;
        Ok(result)
    }

    fn run(
        &self,
        builds: &[Build<'a>],
        mut report: Option<&mut ScenarioResult>,
    ) -> Result<f64, ScoreError> {
        if self.team && builds.len() != self.scenario.resonator_ids.len() {
            return Err(invalid("builds.team"));
        }
        let target = builds
            .iter()
            .find(|b| b.resonator_id() == self.target)
            .ok_or_else(|| invalid("builds.target"))?;
        for (i, b) in builds.iter().enumerate() {
            if !self.scenario.resonator_ids.contains(&b.resonator_id())
                || builds[..i]
                    .iter()
                    .any(|p| p.resonator_id() == b.resonator_id())
            {
                return Err(invalid("builds.resonatorId"));
            }
        }
        let mut own = 0.;
        // Stat weights need no damage, so ranking skips the rotation.
        let entries = if report.is_none() && self.weights.is_some() {
            &[]
        } else {
            self.entries.as_slice()
        };
        for (index, entry) in entries.iter().enumerate() {
            let start = report.as_ref().map_or(0, |r| r.hits.len());
            let mut extras = Ok(());
            let main = entry
                .resolve_entry(builds, |event| match event {
                    Event::Extra(hit) => {
                        if extras.is_ok() {
                            extras = self.add(hit, index, &mut own, report.as_deref_mut());
                        }
                    }
                    Event::Skipped {
                        provider,
                        effect,
                        reason,
                    } => {
                        if let Some(r) = &mut report {
                            r.skipped_effects.push(SkippedEffect {
                                entry_index: index,
                                provider,
                                effect_id: effect.id.clone(),
                                reason,
                            });
                        }
                    }
                })
                .map_err(ScoreError::Invalid)?;
            extras?;
            if let Some(main) = main {
                self.add(&main, index, &mut own, report.as_deref_mut())?;
                if let Some(r) = &mut report {
                    // The resolver emits extras before returning their trigger.
                    r.hits[start..].rotate_right(1);
                }
            } else if let Some(r) = &mut report
                && !r
                    .missing_builds
                    .contains(&self.scenario.hits[index].resonator_id)
            {
                r.skipped_echo_entries.push(index);
            }
        }
        let Some(weights) = &self.weights else {
            return finite(own / self.scenario.duration_seconds);
        };
        let stats = target.final_stats().map_err(ScoreError::Invalid)?;
        finite(
            weights
                .iter()
                .map(|&(key, weight)| {
                    let displayed = match key {
                        StatKey::AtkFlat => stats.atk(),
                        StatKey::HpFlat => stats.hp(),
                        StatKey::DefFlat => stats.def(),
                        _ => stats.stats[key] * 100.,
                    };
                    displayed * weight
                })
                .sum(),
        )
    }

    fn add(
        &self,
        hit: &ResolvedHit<'_>,
        index: usize,
        own: &mut f64,
        report: Option<&mut ScenarioResult>,
    ) -> Result<(), ScoreError> {
        let expected = hit.damage(&self.enemy).map_err(ScoreError::Hit)?.expected;
        let damage = finite(expected * f64::from(hit.count))?;
        let id = hit.resonator_id;
        if self.team || id == self.target {
            *own += damage;
        }
        if let Some(r) = report {
            let HitKind::Damage { category, .. } = hit.row.kind else {
                return Err(ScoreError::Hit(HitError::NotDamage));
            };
            let skill = hit
                .row
                .forte
                .map_or(ScenarioSkill::Category(category), ScenarioSkill::Forte);
            r.hits.push(ScenarioDamage {
                entry_index: index,
                resonator_id: id,
                hit_id: hit.row.id,
                count: hit.count,
                expected,
            });
            if let Some(s) = r
                .skills
                .iter_mut()
                .find(|s| s.resonator_id == id && s.skill == skill)
            {
                s.damage += damage;
            } else {
                r.skills.push(SkillDamage {
                    resonator_id: id,
                    skill,
                    damage,
                });
            }
            let member = r
                .resonators
                .iter_mut()
                .find(|m| m.resonator_id == id)
                .ok_or_else(|| invalid("hit.resonatorId"))?;
            member.damage += damage;
        }
        Ok(())
    }
}

fn finite(value: f64) -> Result<f64, ScoreError> {
    value
        .is_finite()
        .then_some(value)
        .ok_or(ScoreError::Hit(HitError::NonFiniteDamage))
}
