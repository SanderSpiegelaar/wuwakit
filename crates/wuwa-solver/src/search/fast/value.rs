//! Echo advice for supported, owned Resonators only. The client supplies its
//! cost limit. Both comparisons use the same default scenario and floors.
use super::*;
use crate::tuning::{Method, Plan, Tuning, TuningError, tune};
use wuwakit_schema::{ExactTuning, Flag, FullTuning, ResonatorTuning, TuningCost, TuningResult};

pub struct Advice<'a> {
    bundle: &'a GameDataBundle,
    snapshot: &'a SolverSnapshot,
    echo: &'a SolverEcho,
    request: Search<'a>,
    shortlist: Option<usize>,
    plans: Result<[Tuning; 2], TuningError>,
    ids: Vec<u32>,
}

impl<'a> Advice<'a> {
    /// Use None for exhaustive comparisons on small inventories. A cap limits
    /// other Echoes per Resonator, retaining worn items and the baseline.
    pub fn new(
        bundle: &'a GameDataBundle,
        snapshot: &'a SolverSnapshot,
        instance: Uuid,
        cost_limit: u8,
        shortlist: Option<usize>,
    ) -> Result<Self, ScoreError> {
        if cost_limit > 12 {
            return Err(invalid("costLimit", ValidationCode::InvalidField));
        }
        let echo = snapshot
            .echoes
            .iter()
            .find(|e| e.instance_id == instance)
            .ok_or_else(|| invalid("echoes", ValidationCode::MissingField))?;
        let roll = |plan| {
            tune(
                echo,
                &bundle.echo_tables,
                &bundle.upgrade_costs.exp_items,
                plan,
            )
        };
        let plans = roll(Plan::Next).and_then(|next| Ok([next, roll(Plan::Full)?]));
        if matches!(plans, Err(TuningError::InvalidEcho)) {
            return Err(invalid("echoes", ValidationCode::InvalidField));
        }
        let mut ids = Vec::new();
        if plans.is_ok() {
            ids.extend(
                snapshot
                    .resonators
                    .iter()
                    .map(|r| r.resonator_id)
                    .filter(|&id| resonator_default(bundle, id).is_ok()),
            );
            ids.sort_unstable();
        }
        Ok(Self {
            bundle,
            snapshot,
            echo,
            request: Search {
                cost_limit,
                exclude: std::slice::from_ref(&echo.instance_id),
                ..Default::default()
            },
            shortlist,
            plans,
            ids,
        })
    }

    /// The shared result carries Tuners and EXP. Shell Credits are common
    /// to all fits and remain available here, including unknown prices.
    pub fn shell_credits(&self, plan: Plan) -> Option<u64> {
        let [next, full] = self.plans.as_ref().ok()?;
        match plan {
            Plan::Next => next.shell_credits,
            Plan::Full => full.shell_credits,
        }
    }

    pub fn start(&self) -> Steps<'_> {
        Steps {
            advice: self,
            active: None,
            fits: Vec::new(),
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn parallel(&self) -> Result<TuningResult, ScoreError> {
        use rayon::prelude::*;
        let fits = self
            .ids
            .par_iter()
            .map(|&id| {
                let mut job = Job::new(self, id)?;
                // Nearly all time goes to improving the shortlist. Use every core, as `parallel` does.
                while let Some(improve) = &mut job.search.improve {
                    improve.parallel(&mut job.search.run)?;
                    job.search.step(1)?;
                }
                loop {
                    if let Some(fit) = job.step(4096, None)? {
                        return Ok(fit);
                    }
                }
            })
            .collect::<Result<Vec<_>, ScoreError>>()?;
        Ok(self.result(fits))
    }

    fn result(&self, mut fits: Vec<ResonatorTuning>) -> TuningResult {
        match self.plans {
            Err(TuningError::FullyTuned) => return TuningResult::FullyTuned {},
            Err(_) => return TuningResult::NoTuningData {},
            Ok(_) => {}
        }
        // Rank by full-tuning EV, then chance. Unknown baselines sort last.
        let rank = |fit: &ResonatorTuning| match fit.full_tuning {
            FullTuning::Estimated {
                expected_gain_pct,
                upgrade_probability,
                ..
            }
            | FullTuning::Exact(ExactTuning::WithBaseline {
                expected_gain_pct,
                upgrade_probability,
                ..
            }) => (expected_gain_pct, upgrade_probability),
            _ => (-1., -1.),
        };
        fits.sort_by(|a, b| {
            rank(b)
                .partial_cmp(&rank(a))
                .unwrap()
                .then(a.resonator_id.cmp(&b.resonator_id))
        });
        TuningResult::Advice {
            instance_id: self.echo.instance_id,
            fits,
            verdict: None,
        }
    }
}

use std::rc::Rc;

/// Session-local swap results for one immutable account and bundle.
pub struct TuneCache {
    bundle: Rc<GameDataBundle>,
    snapshot: Rc<SolverSnapshot>,
    settings: (u8, Option<usize>),
    swaps: shortlist::Swaps,
}

impl TuneCache {
    pub fn new(bundle: Rc<GameDataBundle>, snapshot: Rc<SolverSnapshot>) -> Self {
        Self {
            bundle,
            snapshot,
            settings: (0, None),
            swaps: Default::default(),
        }
    }

    pub fn step(&mut self, steps: &mut Steps<'_>, budget: usize) -> Result<bool, ScoreError> {
        let a = steps.advice;
        if !std::ptr::eq(a.bundle, &*self.bundle) || !std::ptr::eq(a.snapshot, &*self.snapshot) {
            return steps.step(budget);
        }
        let settings = (a.request.cost_limit, a.shortlist);
        if self.settings != settings {
            self.settings = settings;
            self.swaps = Default::default();
        }
        steps.step_with(budget, Some(&mut self.swaps))
    }
}

pub struct Steps<'a> {
    advice: &'a Advice<'a>,
    active: Option<Job<'a>>,
    fits: Vec<ResonatorTuning>,
}

impl Steps<'_> {
    pub fn completed_fits(&self) -> usize {
        self.fits.len()
    }

    /// Work on at most one Resonator, returning true when all fits are ready.
    /// Drop to cancel. No timer or thread pool is required.
    pub fn step(&mut self, budget: usize) -> Result<bool, ScoreError> {
        self.step_with(budget, None)
    }

    fn step_with(
        &mut self,
        budget: usize,
        swaps: Option<&mut shortlist::Swaps>,
    ) -> Result<bool, ScoreError> {
        let Some(&id) = self.advice.ids.get(self.fits.len()) else {
            return Ok(true);
        };
        if budget == 0 {
            return Ok(false);
        }
        if self.active.is_none() {
            self.active = Some(Job::new(self.advice, id)?);
        }
        if let Some(fit) = self.active.as_mut().unwrap().step(budget, swaps)? {
            self.fits.push(fit);
            self.active = None;
        }
        Ok(self.fits.len() == self.advice.ids.len())
    }

    pub fn finish(mut self) -> Result<TuningResult, ScoreError> {
        while !self.step(4096)? {}
        Ok(self.advice.result(self.fits))
    }
}

struct Layout<'a> {
    weapon: &'a SolverWeapon,
    others: [usize; 4],
    len: usize,
    mains: u8,
}

impl Layout<'_> {
    fn scores(
        &self,
        run: &mut Run<'_>,
        echo: &SolverEcho,
        mut visit: impl FnMut(usize, f64),
    ) -> Result<(), ScoreError> {
        let mut slots = [echo; 5];
        for (slot, &i) in slots.iter_mut().zip(&self.others[..self.len]) {
            *slot = run.pool[i];
        }
        let slots = &mut slots[..=self.len];
        slots.sort_unstable_by_key(|e| e.instance_id);
        for main in 0..slots.len() {
            if self.mains & (1 << main) == 0 {
                continue;
            }
            slots[..=main].rotate_right(1);
            if let Some((_, score)) = run.scorer.score(self.weapon, slots)? {
                visit(main, score);
            }
            slots[..=main].rotate_left(1);
        }
        Ok(())
    }
}

struct Job<'a> {
    search: FastSearch<'a>,
    plans: &'a [Tuning; 2],
    echo: SolverEcho,
    existing: usize,
    cursor: Cursor,
    layouts: Vec<Layout<'a>>,
    plan: usize,
    outcome: usize,
    layout: usize,
    best: f64,
    totals: [Totals; 2],
}

impl<'a> Job<'a> {
    fn new(advice: &'a Advice<'a>, id: u32) -> Result<Self, ScoreError> {
        let e = advice.echo;
        let mut substats = Vec::with_capacity(KEYS.len());
        substats.extend_from_slice(&e.substats);
        // For monotone scenarios, test both levels with every available
        // stat at its maximum. Even this impossible roll must beat the baseline.
        for row in &advice.bundle.echo_tables.substats {
            if row.rarity_stars == e.rarity && !e.substats.iter().any(|r| r.key == row.key) {
                substats.push(StatRoll {
                    key: row.key,
                    value: row.values.iter().copied().fold(0., f64::max) * (1. + 1e-12),
                });
            }
        }
        Ok(Self {
            search: FastSearch::new(
                advice.bundle,
                advice.snapshot,
                id,
                &advice.request,
                advice.shortlist,
            )?,
            plans: advice
                .plans
                .as_ref()
                .expect("only scheduled with tuning data"),
            echo: SolverEcho {
                instance_id: e.instance_id,
                echo_id: e.echo_id,
                sonata_id: e.sonata_id,
                rarity: e.rarity,
                cost: e.cost,
                level: e.level,
                main_stat: e.main_stat,
                second_main_stat: e.second_main_stat,
                owner: EquipmentOwner::Unequipped,
                slot: e.slot,
                fingerprint: String::new(),
                substats,
            },
            existing: e.substats.len(),
            cursor: Cursor::default(),
            layouts: Vec::new(),
            plan: 0,
            outcome: 0,
            layout: 0,
            best: f64::NEG_INFINITY,
            totals: Default::default(),
        })
    }

    fn prepare(&mut self, weapon: &'a SolverWeapon, base: f64) -> Result<(), ScoreError> {
        let run = &mut self.search.run;
        let c = &mut self.cursor;
        // Defer all floor checks until the tuned Echo is present.
        let cost = self.echo.cost + c.off[..c.len].iter().map(|&i| run.pool[i].cost).sum::<u8>();
        let limit = run.scorer.request.cost_limit;
        if cost <= limit {
            let mut layout = Layout {
                weapon,
                others: c.off,
                len: c.len,
                mains: u8::MAX,
            };
            if self.search.monotone {
                let mut mains = 0;
                for plan in self.plans {
                    self.echo.level = plan.level;
                    layout.scores(run, &self.echo, |main, score| {
                        if rank_score(score) >= rank_score(base) {
                            mains |= 1 << main;
                        }
                    })?;
                }
                layout.mains = mains;
            }
            if layout.mains != 0 {
                self.layouts.push(layout);
            }
        }
        c.advance(run.pool.len(), cost < limit);
        Ok(())
    }

    fn score_layout(&mut self, base: f64) -> Result<(), ScoreError> {
        let run = &mut self.search.run;
        let plan = &self.plans[self.plan];
        let outcome = &plan.outcomes[self.outcome];
        if self.layout == 0 {
            // Build::new resolves both main stats from the level and key.
            self.echo.level = plan.level;
            self.echo.substats.truncate(self.existing);
            self.echo.substats.extend_from_slice(outcome.rolls());
            self.best = base;
        }
        let layout = &self.layouts[self.layout];
        layout.scores(run, &self.echo, |_, score| self.best = self.best.max(score))?;
        self.layout += 1;
        if self.layout == self.layouts.len() {
            self.layout = 0;
            // Addition order changes the last digits, so compare as the search ranks.
            let gain = if rank_score(self.best) > rank_score(base) {
                100. * (self.best - base) / base
            } else {
                0.
            };
            self.totals[self.plan].add(outcome.probability, gain);
            self.outcome += 1;
            if self.outcome == plan.outcomes.len() {
                self.outcome = 0;
                self.plan += 1;
            }
        }
        Ok(())
    }

    fn step(
        &mut self,
        budget: usize,
        swaps: Option<&mut shortlist::Swaps>,
    ) -> Result<Option<ResonatorTuning>, ScoreError> {
        let before = self.search.evaluations();
        if !self.search.step_with(budget, swaps)? {
            return Ok(None);
        }
        let remaining = budget - (self.search.evaluations() - before) as usize;
        // A percentage gain needs a positive reference score.
        let baseline = self
            .search
            .run
            .scorer
            .best
            .first()
            .map(|b| b.score)
            .filter(|&v| v > 0.);
        if let Some(base) = baseline {
            for _ in 0..remaining {
                if let Some(&weapon) = self.search.run.weapons.get(self.cursor.task) {
                    self.prepare(weapon, base)?;
                } else if self.layouts.is_empty() {
                    break;
                } else {
                    self.score_layout(base)?;
                    if self.plan == self.plans.len() {
                        break;
                    }
                }
            }
            if self.cursor.task < self.search.run.weapons.len()
                || (!self.layouts.is_empty() && self.plan < self.plans.len())
            {
                return Ok(None);
            }
        }
        let truncated = self.search.truncated || !self.search.run.scorer.gear_complete();
        let result =
            |i: usize| self.totals[i].result(&self.plans[i], baseline.is_some(), truncated);
        let FullTuning::Exact(next_tune) = result(0)? else {
            unreachable!("one roll is exact")
        };
        Ok(Some(ResonatorTuning {
            resonator_id: self.search.run.scorer.state.resonator_id,
            next_tune,
            full_tuning: result(1)?,
        }))
    }
}

#[derive(Default)]
struct Totals {
    chance: f64,
    gain: f64,
    square: f64,
}
impl Totals {
    fn add(&mut self, p: f64, gain: f64) {
        if gain > 0. {
            self.chance += p;
        }
        self.gain += p * gain;
        self.square += p * gain * gain;
    }

    fn result(
        &self,
        plan: &Tuning,
        baseline: bool,
        shortlist_truncated: bool,
    ) -> Result<FullTuning, ScoreError> {
        let cost = TuningCost {
            expected_tuners: plan.tuners,
            expected_echo_exp: plan
                .estimated_exp
                .try_into()
                .map_err(|_| invalid("estimatedExp", ValidationCode::InvalidField))?,
            echo_exp_estimated: true,
        };
        let upgrade_probability = self.chance.min(1.);
        let expected_gain_pct = self.gain;
        Ok(if !baseline {
            FullTuning::Exact(ExactTuning::NoBaseline {
                no_baseline: Flag,
                estimated: Flag,
                shortlist_truncated,
                cost,
            })
        } else if plan.method == Method::Exact {
            FullTuning::Exact(ExactTuning::WithBaseline {
                no_baseline: Flag,
                estimated: Flag,
                upgrade_probability,
                expected_gain_pct,
                shortlist_truncated,
                cost,
            })
        } else {
            let n = plan.outcomes.len() as f64;
            FullTuning::Estimated {
                no_baseline: Flag,
                estimated: Flag,
                upgrade_probability,
                expected_gain_pct,
                upgrade_probability_standard_error: (upgrade_probability
                    * (1. - upgrade_probability)
                    / n)
                    .sqrt(),
                expected_gain_pct_standard_error: ((self.square - self.gain * self.gain).max(0.)
                    / (n - 1.))
                    .sqrt(),
                shortlist_truncated,
                cost,
            }
        })
    }
}
