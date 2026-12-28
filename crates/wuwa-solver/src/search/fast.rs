use super::*;
use wuwakit_schema::bundle::resonator_defaults::DefaultScore;

// Signed modifiers and resistances above 100% can reverse a stat's effect.
// In that case visit every branch, including ties and floor failures.
fn monotone_damage(bundle: &GameDataBundle, id: u32, request: &Search<'_>) -> bool {
    use wuwakit_schema::bundle::effects::{EffectKind::*, EffectValue};
    let entities = &bundle.entities;
    let positive = |amount: EffectValue| match amount {
        EffectValue::Fixed { value } => value >= 0.,
        EffectValue::Passive { .. } => true,
    };
    let effects = entities
        .resonators
        .iter()
        .map(|r| &r.entity)
        .chain(entities.weapons.iter().map(|w| &w.entity))
        .chain(entities.echoes.iter().map(|e| &e.entity))
        .chain(entities.sonatas.iter().map(|s| &s.entity));
    let safe_enemy = |enemy: &Enemy| {
        enemy.resistances_pct.values().all(|&r| r <= 100.)
            && enemy.enemy_base_def.is_none_or(|d| d >= 0.)
    };
    let kit = entities
        .resonators
        .iter()
        .find(|r| r.id == id)
        .expect("checked Resonator");
    request.stage.map_or_else(
        || bundle.combat_constants.enemies.iter().all(safe_enemy),
        safe_enemy,
    ) && kit.levels.iter().all(|l| {
        l.crit_dmg_pct >= 100.
            && l.crit_rate_pct >= 0.
            && l.base_atk_points >= 0.
            && l.base_def_points >= 0.
            && l.base_hp_points >= 0.
            && l.energy_regen_pct >= 0.
    }) && kit.minor_nodes.iter().all(|stat| stat.value >= 0.)
        && kit
            .hits
            .iter()
            .chain(
                entities
                    .echoes
                    .iter()
                    .flat_map(|e| e.hits_by_rarity.values().flatten()),
            )
            .flat_map(|h| &h.levels)
            .all(|l| l.multiplier_pct >= 0. && l.flat_points >= 0.)
        && entities.weapons.iter().all(|w| {
            w.passive_values_by_rank
                .iter()
                .flatten()
                .all(|p| p.value >= 0.)
                && w.levels
                    .iter()
                    .all(|l| l.base_atk_points >= 0. && l.secondary_stat.value >= 0.)
        })
        && effects.flat_map(|e| &e.effects).all(|e| match e.effect {
            StatBonus { amount, .. }
            | DamageBonus {
                amount_pct: amount, ..
            }
            | Deepen {
                amount_pct: amount, ..
            } => positive(amount),
            MultiplierIncrease { amount_pct, .. } | CritDmg { amount_pct, .. } => amount_pct >= 0.,
            ExtraHits {
                damage_reduction_pct,
                ..
            } => damage_reduction_pct <= 100.,
            CritOverflow {
                step_pct,
                crit_dmg_per_step_pct,
                cap_pct,
                ..
            } => step_pct > 0. && crit_dmg_per_step_pct >= 0. && cap_pct >= 0.,
            DefIgnore { .. } | Unsupported { .. } => true,
        })
}

mod bounds;
mod dominance;
mod shortlist;
use bounds::Bounds;
use wuwakit_schema::{StatKey, StatRoll};

const KEYS: [StatKey; HavocDmg as usize + 1] = [
    HpFlat,
    HpPct,
    AtkFlat,
    AtkPct,
    DefFlat,
    DefPct,
    CritRate,
    CritDmg,
    EnergyRegen,
    BasicDmg,
    HeavyDmg,
    SkillDmg,
    LiberationDmg,
    HealingBonus,
    GlacioDmg,
    FusionDmg,
    ElectroDmg,
    AeroDmg,
    SpectroDmg,
    HavocDmg,
];
type Values = [f64; KEYS.len()];

fn values(e: &SolverEcho) -> Values {
    let mut v = [0.; KEYS.len()];
    for roll in [e.main_stat, e.second_main_stat].iter().chain(&e.substats) {
        v[roll.key as usize] += roll.value;
    }
    v
}

#[derive(Default)]
struct Cursor {
    task: usize,
    off: [usize; 4],
    len: usize,
    bounded: bool,
    rolls: Vec<StatRoll>,
}

impl Cursor {
    fn new(task: usize) -> Self {
        Self {
            task,
            rolls: Vec::with_capacity(KEYS.len() + 5),
            ..Default::default()
        }
    }

    fn advance(&mut self, n: usize, descend: bool) {
        self.bounded = false;
        if descend && self.len < 4 {
            let start = if self.len == 0 {
                0
            } else {
                self.off[self.len - 1] + 1
            };
            if start < n {
                self.off[self.len] = start;
                self.len += 1;
                return;
            }
        }
        while self.len > 0 {
            self.off[self.len - 1] += 1;
            if self.off[self.len - 1] < n {
                return;
            }
            self.len -= 1;
        }
        self.task += 1;
    }

    fn tick(
        &mut self,
        scorer: &mut Scorer<'_>,
        pool: &[&SolverEcho],
        weapons: &[&SolverWeapon],
        bounds: &Bounds,
    ) -> Result<(), ScoreError> {
        let weapon = weapons[self.task / (pool.len() + 1)];
        let main_index = self.task % (pool.len() + 1);
        let Some(&main) = pool.get(main_index) else {
            scorer.visit(weapon, &[])?;
            self.task += 1;
            return Ok(());
        };
        let mut slots = [main; 5];
        let mut cost = main.cost;
        for (i, &index) in self.off[..self.len].iter().enumerate() {
            if index == main_index {
                self.advance(pool.len(), false);
                return Ok(());
            }
            slots[i + 1] = pool[index];
            cost += pool[index].cost;
        }
        let limit = scorer.request.cost_limit;
        if cost > limit {
            self.advance(pool.len(), false);
            return Ok(());
        }
        let echoes = &mut slots[..=self.len];
        echoes[1..].sort_unstable_by_key(|e| e.instance_id);
        let start = self.off[..self.len].last().map_or(0, |i| i + 1);
        let free = (4 - self.len).min(usize::from(limit - cost));
        if !self.bounded
            && pool.len() - start >= 2
            && let Some(max) = bounds.remaining(echoes, start, free)
        {
            self.bounded = true;
            self.rolls.clear();
            self.rolls.extend_from_slice(&main.substats);
            for (key, &value) in KEYS.into_iter().zip(max) {
                if value > 0. {
                    // Round upward past summation noise and whole-step buffs.
                    self.rolls.push(StatRoll {
                        key,
                        value: value * (1. + 1e-12),
                    });
                }
            }
            let upper = SolverEcho {
                instance_id: main.instance_id,
                echo_id: main.echo_id,
                sonata_id: main.sonata_id,
                cost: main.cost,
                rarity: main.rarity,
                level: main.level,
                main_stat: main.main_stat,
                second_main_stat: main.second_main_stat,
                substats: std::mem::take(&mut self.rolls),
                owner: EquipmentOwner::Unequipped,
                fingerprint: String::new(),
                slot: None,
            };
            echoes[0] = &upper;
            let bound = scorer.score(weapon, echoes)?;
            self.rolls = upper.substats;
            let cutoff = if scorer.best.len() == scorer.request.top {
                rank_score(scorer.best.last().unwrap().score)
            } else {
                f32::NEG_INFINITY
            }
            .max(bounds.seed.unwrap_or(f32::NEG_INFINITY));
            if bound.is_none_or(|(_, score)| rank_score(score) < cutoff) {
                self.advance(pool.len(), false);
            }
            return Ok(());
        }
        scorer.visit(weapon, echoes)?;
        self.advance(pool.len(), cost < limit);
        Ok(())
    }
}

/// Stop between steps to pause, resume with another step, or consume with
/// cancel to report only the candidates already seen.
pub struct FastSearch<'a> {
    run: Run<'a>,
    bounds: Bounds,
    improve: Option<shortlist::Improve<'a>>,
    monotone: bool,
    cursor: Cursor,
    truncated: bool,
    evaluations: u64,
}

impl<'a> FastSearch<'a> {
    /// None searches the whole bag. An explicit shortlist keeps required
    /// and worn items even when they exceed the requested number. Remaining
    /// places prioritize scenario score, floor stats, costs and set coverage.
    /// Use a cap or bounded steps for large bags with few dominated copies.
    /// A cap can miss the only legal build, so pass None for small bags.
    pub fn new(
        bundle: &'a GameDataBundle,
        snapshot: &'a SolverSnapshot,
        id: u32,
        request: &'a Search<'a>,
        shortlist: Option<usize>,
    ) -> Result<Self, ScoreError> {
        let mut run = Run::new(bundle, snapshot, id, request)?;
        // Team searches enter through from_run and need every physical copy.
        if request.top == 1 {
            let owner = EquipmentOwner::Equipped(id);
            let key = |w: &SolverWeapon| (w.weapon_id, w.level, w.ascension, w.rank);
            run.weapons.sort_unstable_by_key(|w| {
                (
                    key(w),
                    !request.include.contains(&w.instance_id),
                    w.owner != owner,
                    w.instance_id,
                )
            });
            run.weapons.dedup_by_key(|w| key(w));
            run.weapons.sort_unstable_by_key(|w| w.instance_id);
        }
        Self::from_run(run, shortlist)
    }

    // A full team list can skip local swaps, but still needs the Sonata plans.
    pub(super) fn step_list(&mut self) -> Result<bool, ScoreError> {
        if let Some(improve) = &mut self.improve {
            improve.team_list = true;
        }
        Ok(self.step(1)?
            || (self.run.scorer.best.len() == self.run.scorer.request.top
                && self
                    .improve
                    .as_ref()
                    .is_some_and(shortlist::Improve::sets_complete)))
    }

    pub(super) fn into_candidates(self) -> Vec<Candidate<'a>> {
        self.run.scorer.best
    }

    pub(super) fn from_run(mut run: Run<'a>, shortlist: Option<usize>) -> Result<Self, ScoreError> {
        let bundle = run.scorer.bundle;
        let id = run.scorer.state.resonator_id;
        let request = &run.scorer.request;

        // With five required pieces no other Echo fits.
        if let Some((set, 5)) = run.scorer.constraints.required {
            run.pool.retain(|e| e.sonata_id == set);
        }
        let default = resonator_default(bundle, id).map_err(ScoreError::Unsupported)?;
        let monotone = run
            .pool
            .iter()
            .all(|e| e.substats.iter().all(|r| r.value >= 0.))
            && match &default.score {
                DefaultScore::StatWeights { weights } => weights.values().all(|&w| w >= 0.),
                DefaultScore::OwnDps {} => monotone_damage(bundle, id, request),
            };
        if monotone {
            dominance::prune(&mut run, default);
        }
        run.pool.sort_by_key(|e| e.instance_id);
        let improve = shortlist
            .filter(|&n| n < run.pool.len())
            .map(|limit| shortlist::Improve::new(&run.pool, limit));
        let truncated = improve.is_some();
        let bounds = Bounds::new(&run, monotone && !truncated);
        Ok(Self {
            run,
            bounds,
            improve,
            monotone,
            cursor: Cursor::new(0),
            truncated,
            evaluations: 0,
        })
    }

    fn tasks(&self) -> usize {
        self.run.weapons.len() * (self.run.pool.len() + 1)
    }

    /// Counts bounded work units including bound checks and rejected layouts.
    pub fn evaluations(&self) -> u64 {
        self.evaluations
    }

    /// Returns true once all shortlisted layouts have been visited.
    pub fn step(&mut self, budget: usize) -> Result<bool, ScoreError> {
        self.step_with(budget, None)
    }

    fn step_with(
        &mut self,
        budget: usize,
        mut swaps: Option<&mut shortlist::Swaps>,
    ) -> Result<bool, ScoreError> {
        for _ in 0..budget {
            if let Some(improve) = &mut self.improve {
                if improve.tick(
                    &mut self.run,
                    &mut self.cursor,
                    &mut self.bounds,
                    self.monotone,
                    swaps.as_deref_mut(),
                )? {
                    self.truncated = self.run.pool.len() < improve.len();
                    self.improve = None;
                    self.cursor = Cursor::new(0);
                    self.bounds = Bounds::new(&self.run, self.monotone);
                    // Rayon workers start without these builds and need the cutoff.
                    let scorer = &self.run.scorer;
                    if scorer.best.len() == scorer.request.top {
                        self.bounds.seed = scorer.best.last().map(|b| rank_score(b.score));
                    }
                }
                self.evaluations += 1;
                continue;
            }
            if self.cursor.task == self.tasks() {
                break;
            }
            self.cursor.tick(
                &mut self.run.scorer,
                &self.run.pool,
                &self.run.weapons,
                &self.bounds,
            )?;
            self.evaluations += 1;
        }
        Ok(self.improve.is_none() && self.cursor.task == self.tasks())
    }

    pub fn cancel(self) -> Result<SearchResult, ScoreError> {
        let done = self.improve.is_none() && self.cursor.task == self.tasks();
        let complete = !self.truncated && done;
        self.run.scorer.finish(complete)
    }

    pub fn finish(mut self) -> Result<SearchResult, ScoreError> {
        while !self.step(usize::MAX)? {}
        self.cancel()
    }
}

#[cfg(not(target_arch = "wasm32"))]
/// Search the same pool as FastSearch, partitioned by weapon and main Echo.
pub fn parallel(
    bundle: &GameDataBundle,
    snapshot: &SolverSnapshot,
    id: u32,
    request: &Search<'_>,
    shortlist: Option<usize>,
) -> Result<SearchResult, ScoreError> {
    use rayon::prelude::*;
    let mut search = FastSearch::new(bundle, snapshot, id, request, shortlist)?;
    while search.improve.is_some() {
        search.improve.as_mut().unwrap().parallel(&mut search.run)?;
        search.step(1)?;
    }
    let tasks = search.tasks();
    let workers = rayon::current_num_threads().min(tasks);
    let next = std::sync::atomic::AtomicUsize::new(0);
    let results: Result<Vec<_>, ScoreError> = (0..workers)
        .into_par_iter()
        .map(|_| {
            let mut scorer = Run::new(bundle, snapshot, id, request)?.scorer;
            let mut cursor = Cursor::new(0);
            loop {
                let task = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                if task >= tasks {
                    break;
                }
                cursor.task = task;
                while cursor.task == task {
                    cursor.tick(
                        &mut scorer,
                        &search.run.pool,
                        &search.run.weapons,
                        &search.bounds,
                    )?;
                }
            }
            Ok(scorer.best)
        })
        .collect();
    for candidate in results?.into_iter().flatten() {
        candidate.retain(&mut search.run.scorer.best, request.top);
    }
    search.run.scorer.finish(!search.truncated)
}

pub mod value;
