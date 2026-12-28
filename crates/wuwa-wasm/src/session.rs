mod comparison;
mod diagnostic;

use std::{collections::HashSet, rc::Rc};

use crate::interchange;
use self_cell::self_cell;
use wasm_bindgen::prelude::*;
use wuwakit_formulas::{effects::Build, scenario::ScenarioPlan};
use wuwakit_schema::{
    BuildResult, GameDataBundle, Loadout, SolverRequest, SolverSnapshot, ValidationCode::*,
    bundle::BundleError, validate_bundle,
};
use wuwakit_schema::{MaterialBalance, SquadRequest, WeightedSquad, WosDocument};
use wuwakit_solver::search::{
    FastSearch, Search,
    value::{Advice, Steps, TuneCache},
};
use wuwakit_solver::{
    search::multi::{MultiSearch, Squad},
    waveplate::ranking,
};

use crate::wire::{account, decode, error, output, score, snapshot_error, validation};

#[wasm_bindgen]
pub struct Session {
    bundle: Rc<GameDataBundle>,
    loaded: Option<(Rc<WosDocument>, Rc<SolverSnapshot>)>,
    tuning: Option<TuneCache>,
    state: State,
    results: diagnostic::Results,
}

enum State {
    Idle,
    Running(Job),
    Done(JsValue, Option<diagnostic::Teams>),
}

struct Inputs {
    bundle: Rc<GameDataBundle>,
    snapshot: Rc<SolverSnapshot>,
    account: Rc<WosDocument>,
    request: SolverRequest,
}

// Search borrows the request slices. The cursors in turn borrow Search or Advice.
self_cell!(
    struct Prepared {
        owner: Inputs,
        #[covariant]
        dependent: Plan,
    }
);

enum Plan<'a> {
    Evaluate(Vec<Build<'a>>, ScenarioPlan<'a>),
    Search(u32, Search<'a>, Option<usize>),
    Tune(Advice<'a>),
    Teams(Vec<TeamInput<'a>>),
    Bottlenecks(TeamInput<'a>),
    Farming(Rc<ranking::Plan>),
    Converted(JsValue),
}

self_cell!(
    struct Job {
        owner: Prepared,
        #[not_covariant]
        dependent: Cursor,
    }
);

type Cursor<'a> = Option<Work<'a>>;

enum Work<'a> {
    Evaluate(&'a [Build<'a>], &'a ScenarioPlan<'a>),
    Search(Box<FastSearch<'a>>),
    Tune(Box<Steps<'a>>),
    Teams(Box<MultiSearch<'a>>),
    Ready(JsValue),
}

struct TeamInput<'a> {
    request: &'a SquadRequest,
    overrides: Vec<(u32, Search<'a>)>,
}

impl<'a> TeamInput<'a> {
    fn new(request: &'a SquadRequest) -> Self {
        let overrides = request
            .overrides
            .iter()
            .map(|m| {
                (
                    m.resonator_id,
                    Search {
                        cost_limit: m.cost_limit,
                        energy_regen_floor_pct: m.energy_regen_floor_pct,
                        crit_rate_floor_pct: m.crit_rate_floor_pct,
                        include: &m.include,
                        exclude: &m.exclude,
                        ..Search::default()
                    },
                )
            })
            .collect();
        Self { request, overrides }
    }

    fn squad(&self) -> Squad<'_> {
        Squad {
            scenario: &self.request.scenario,
            stage: self.request.stage.as_ref(),
            weight: self.request.weight,
            overrides: &self.overrides,
        }
    }
}

impl Inputs {
    fn farming(
        &self,
        squads: &[WeightedSquad],
        balances: &[MaterialBalance],
        per_day: u32,
        days: u32,
    ) -> Result<Plan<'_>, JsValue> {
        if squads.is_empty() {
            return Err(error(InvalidField, "squads", "Expected at least one squad"));
        }
        let squads: Vec<_> = squads
            .iter()
            .map(|s| Squad {
                scenario: &s.scenario,
                stage: s.stage.as_ref(),
                weight: s.weight,
                overrides: &[],
            })
            .collect();
        let plan = ranking::plan(
            &self.bundle,
            &self.snapshot,
            &squads,
            balances,
            per_day,
            days,
        )
        .map_err(score)?;
        Ok(Plan::Farming(Rc::new(plan)))
    }

    fn prepare(&self) -> Result<Plan<'_>, JsValue> {
        let bundle = &self.bundle;
        let snapshot = &self.snapshot;
        Ok(match &self.request {
            SolverRequest::TeamSearch { squads } => {
                Plan::Teams(squads.iter().map(TeamInput::new).collect())
            }
            SolverRequest::Bottlenecks { squad } => Plan::Bottlenecks(TeamInput::new(squad)),
            SolverRequest::Ranking { squads, balances } => self.farming(squads, balances, 0, 0)?,
            SolverRequest::Schedule {
                squads,
                balances,
                waveplates_per_day,
                days,
            } => self.farming(squads, balances, *waveplates_per_day, *days)?,
            SolverRequest::Import { format, json } => {
                Plan::Converted(interchange::import(format, json, &self.account, bundle)?)
            }
            SolverRequest::Export { format } => {
                Plan::Converted(interchange::export(format, &self.account, bundle)?)
            }
            SolverRequest::ReviewImport { plan, answers } => Plan::Converted(output(
                &plan.review(answers, bundle).map_err(interchange::issues)?,
            )?),
            SolverRequest::ApplyImport { plan, answers } => Plan::Converted(output(
                &plan
                    .apply(&self.account, answers, bundle)
                    .map_err(interchange::issues)?,
            )?),
            SolverRequest::Evaluate {
                loadout,
                teammates,
                scenario,
                stage,
            } => Plan::Evaluate(
                self.builds(loadout, teammates)?,
                ScenarioPlan::new(bundle, loadout.resonator_id, scenario, stage.as_ref())
                    .map_err(score)?
                    .with_unlocks(&snapshot.unlocks),
            ),
            SolverRequest::Search {
                resonator_id,
                scenario,
                stage,
                cost_limit,
                energy_regen_floor_pct,
                crit_rate_floor_pct,
                include,
                exclude,
                shortlist,
            } => {
                // A search for an absent item can only end after every combination.
                if include.iter().any(|id| {
                    !snapshot.echoes.iter().any(|e| e.instance_id == *id)
                        && !snapshot.weapons.iter().any(|w| w.instance_id == *id)
                }) {
                    return Err(error(
                        MissingField,
                        "include",
                        "Record absent from snapshot",
                    ));
                }
                let weapons = snapshot
                    .weapons
                    .iter()
                    .filter(|w| include.contains(&w.instance_id));
                if weapons.count() > 1 || include.iter().any(|id| exclude.contains(id)) {
                    return Err(error(
                        InvalidField,
                        "include",
                        "Items cannot be used together",
                    ));
                }
                Plan::Search(
                    *resonator_id,
                    Search {
                        scenario: scenario.as_deref(),
                        stage: stage.as_ref(),
                        cost_limit: *cost_limit,
                        energy_regen_floor_pct: *energy_regen_floor_pct,
                        crit_rate_floor_pct: *crit_rate_floor_pct,
                        include,
                        exclude,
                        ..Search::default()
                    },
                    shortlist.map(|n| n as usize),
                )
            }
            SolverRequest::Tune {
                instance_id,
                cost_limit,
                shortlist,
            } => Plan::Tune(
                Advice::new(
                    bundle,
                    snapshot,
                    *instance_id,
                    *cost_limit,
                    shortlist.map(|n| n as usize),
                )
                .map_err(score)?,
            ),
        })
    }

    fn builds(&self, own: &Loadout, team: &[Loadout]) -> Result<Vec<Build<'_>>, JsValue> {
        let mut used = HashSet::new();
        for member in std::iter::once(own).chain(team) {
            let items = member.echo_instance_ids.iter().flatten();
            if team
                .iter()
                .filter(|t| t.resonator_id == member.resonator_id)
                .count()
                + usize::from(own.resonator_id == member.resonator_id)
                > 1
                || !items
                    .chain([&member.weapon_instance_id])
                    .all(|id| used.insert(id))
            {
                return Err(error(
                    InvalidSlot,
                    "teammates",
                    "Expected distinct Resonators and instances",
                ));
            }
        }
        std::iter::once(own)
            .chain(team)
            .map(|l| self.build(l))
            .collect()
    }

    fn build(&self, loadout: &Loadout) -> Result<Build<'_>, JsValue> {
        let snapshot = &self.snapshot;
        let missing = |path| error(MissingField, path, "Record absent from snapshot");
        let state = snapshot
            .resonators
            .iter()
            .find(|r| r.resonator_id == loadout.resonator_id)
            .ok_or_else(|| missing("resonatorId"))?;
        let weapon = snapshot
            .weapons
            .iter()
            .find(|w| w.instance_id == loadout.weapon_instance_id)
            .ok_or_else(|| missing("weaponInstanceId"))?;
        let mut echoes = Vec::new();
        let ids = &loadout.echo_instance_ids;
        for id in ids.iter().flatten() {
            if ids.first() == Some(&None)
                || ids.iter().flatten().filter(|other| *other == id).count() > 1
            {
                return Err(error(
                    InvalidSlot,
                    "echoInstanceIds",
                    "Expected a main Echo and distinct instances",
                ));
            }
            echoes.push(
                snapshot
                    .echoes
                    .iter()
                    .find(|e| e.instance_id == *id)
                    .ok_or_else(|| missing("echoInstanceIds"))?,
            );
        }
        if echoes.iter().map(|e| u32::from(e.cost)).sum::<u32>() > 12 {
            return Err(error(
                InvalidField,
                "echoInstanceIds",
                "Echo cost exceeds 12",
            ));
        }
        Build::new(&self.bundle, state, weapon, &echoes).map_err(validation)
    }
}

impl Prepared {
    fn start(&self) -> Result<Work<'_>, JsValue> {
        let input = self.borrow_owner();
        Ok(match self.borrow_dependent() {
            Plan::Teams(teams) => {
                let squads: Vec<_> = teams.iter().map(TeamInput::squad).collect();
                Work::Teams(Box::new(
                    MultiSearch::new(&input.bundle, &input.snapshot, &squads).map_err(score)?,
                ))
            }
            Plan::Bottlenecks(team) => Work::Ready(output(
                &MultiSearch::bottlenecks(&input.bundle, &input.snapshot, &team.squad())
                    .map_err(score)?,
            )?),
            Plan::Farming(plan) => {
                // Activity IDs must be JSON object keys.
                let value = serde_json::to_value(plan.as_ref())
                    .map_err(|e| error(InvalidField, "result", e.to_string()))?;
                Work::Ready(output(&value)?)
            }
            Plan::Converted(value) => Work::Ready(value.clone()),
            Plan::Evaluate(builds, plan) => Work::Evaluate(builds, plan),
            Plan::Search(id, request, cap) => Work::Search(Box::new(
                FastSearch::new(&input.bundle, &input.snapshot, *id, request, *cap)
                    .map_err(score)?,
            )),
            Plan::Tune(advice) => Work::Tune(Box::new(advice.start())),
        })
    }
}

#[wasm_bindgen]
impl Session {
    #[wasm_bindgen(constructor)]
    pub fn new(bundle_json: &str) -> Result<Session, JsValue> {
        // Another version may hold unknown fields, so check it before the strict parse.
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Header {
            required_wos_schema_version: u32,
        }
        let header: Header = decode(bundle_json)?;
        if header.required_wos_schema_version != wuwakit_schema::WOS_SCHEMA_VERSION {
            return Err(error(
                UnsupportedSchemaVersion,
                "requiredWosSchemaVersion",
                "Unsupported bundle version",
            ));
        }
        let bundle = decode(bundle_json)?;
        validate_bundle(&bundle).map_err(|e| match e {
            BundleError::UnsupportedSchema(_) => error(
                UnsupportedSchemaVersion,
                "requiredWosSchemaVersion",
                "Unsupported bundle version",
            ),
            BundleError::MissingReference(path) => {
                error(MissingPatchData, path, "Missing bundle reference")
            }
            BundleError::Invalid(path) | BundleError::Duplicate(path) => {
                error(InvalidField, path, "Invalid bundle field")
            }
        })?;
        Ok(Self {
            bundle: Rc::new(bundle),
            loaded: None,
            tuning: None,
            state: State::Idle,
            results: diagnostic::Results::default(),
        })
    }

    /// Only the patch bundle is needed. No account or search is required.
    #[wasm_bindgen(js_name = tuningOdds)]
    pub fn tuning_odds(&self, json: &str) -> Result<JsValue, JsValue> {
        output(
            &wuwakit_solver::tuning::tuning_odds(
                &decode(json)?,
                &self.bundle.echo_tables,
                &self.bundle.upgrade_costs.exp_items,
            )
            .map_err(validation)?,
        )
    }

    /// Calculate one pool from its coverage and stored history, independently of search.
    pub fn pity(&self, json: &str) -> Result<JsValue, JsValue> {
        #[derive(serde::Deserialize)]
        #[serde(deny_unknown_fields)]
        struct History {
            coverage: wuwakit_schema::ConveneCoverage,
            pulls: Vec<wuwakit_schema::ConvenePull>,
            banners: Vec<wuwakit_schema::ConfirmedBanner>,
        }
        let history: History = decode(json)?;
        output(&wuwakit_solver::pity::pity(
            &self.bundle.convene,
            &history.coverage,
            &history.pulls,
            &history.banners,
        ))
    }

    /// Returns the gaps for skipped items. Only requested Resonators require complete records.
    #[wasm_bindgen(js_name = loadAccount)]
    pub fn load_account(&mut self, json: &str, requested: &[u32]) -> Result<JsValue, JsValue> {
        self.state = State::Idle;
        let loaded = self.loaded.take();
        let tuning = self.tuning.take();
        let results = std::mem::take(&mut self.results);
        let doc = account(json)?;
        let snapshot =
            SolverSnapshot::build(&doc, &self.bundle, requested).map_err(snapshot_error)?;
        let gaps = output(&snapshot.unknown_fields)?;
        // The worker reloads the same document before each row of a tuning batch.
        if let Some((previous, old)) = loaded
            && *previous == doc
            && old.resonators == snapshot.resonators
        {
            self.results = results;
            self.tuning = tuning;
            self.loaded = Some((previous, old));
        } else {
            let snapshot = Rc::new(snapshot);
            self.tuning = Some(TuneCache::new(self.bundle.clone(), snapshot.clone()));
            self.loaded = Some((Rc::new(doc), snapshot));
        }
        Ok(gaps)
    }

    /// Validates an account and reports snapshot gaps without replacing the loaded one.
    #[wasm_bindgen(js_name = inspectAccount)]
    pub fn inspect_account(&self, json: &str) -> Result<JsValue, JsValue> {
        let doc = account(json)?;
        let requested: Vec<u32> = doc.resonators.iter().map(|r| r.resonator_id).collect();
        let gaps = match SolverSnapshot::build(&doc, &self.bundle, &requested) {
            Ok(snapshot) => snapshot.unknown_fields,
            Err(issues) => issues,
        };
        output(&(doc, gaps))
    }

    /// Inventory tuning and planner batches can share the same loaded snapshot.
    #[wasm_bindgen(js_name = beginCleanup)]
    pub fn begin_cleanup(&mut self) {
        self.results.settings = None;
        self.results.tuning.clear();
    }

    pub fn start(&mut self, json: &str) -> Result<(), JsValue> {
        self.state = State::Idle;
        let (account, snapshot) = self
            .loaded
            .clone()
            .ok_or_else(|| error(MissingField, "account", "Load an account first"))?;
        let input = Inputs {
            bundle: self.bundle.clone(),
            snapshot,
            account,
            request: decode(json).inspect_err(|_| self.results = diagnostic::Results::default())?,
        };
        match &input.request {
            SolverRequest::Schedule { .. } => self.results.schedule = None,
            SolverRequest::TeamSearch { .. } => self.results.teams = None,
            SolverRequest::Tune {
                instance_id,
                cost_limit,
                shortlist,
            } => {
                let settings = Some((*cost_limit, *shortlist));
                if self.results.settings != settings {
                    self.begin_cleanup();
                } else {
                    self.results.tuning.remove(instance_id);
                    if self.results.tuning.is_empty() {
                        self.results.settings = None;
                    }
                }
            }
            _ => {}
        }
        if let SolverRequest::Search { resonator_id, .. } = &input.request
            && input
                .snapshot
                .resonators
                .iter()
                .any(|r| r.resonator_id == *resonator_id)
            && !input
                .bundle
                .resonator_defaults
                .iter()
                .any(|d| d.resonator_id == *resonator_id)
        {
            self.state = State::Done(output(&BuildResult::UnsupportedResonator {})?, None);
            return Ok(());
        }
        let plan = Prepared::try_new(input, Inputs::prepare)?;
        let job = Job::try_new(plan, |p| p.start().map(Some))?;
        self.state = State::Running(job);
        Ok(())
    }

    /// Returns true when result() is ready. Yield to the worker between calls.
    pub fn step(&mut self, budget: f64) -> Result<bool, JsValue> {
        if !(1.0..=f64::from(u32::MAX)).contains(&budget) || budget.fract() != 0. {
            return Err(error(
                InvalidField,
                "budget",
                "Expected a positive integer step budget",
            ));
        }
        let job = match &mut self.state {
            State::Running(job) => job,
            State::Done(..) => return Ok(true),
            State::Idle => return Err(no_job()),
        };
        let next = job.with_dependent_mut(|plan, cursor| {
            let mut work = cursor.take().ok_or_else(no_job)?;
            let budget = budget as usize;
            let ready = match &mut work {
                Work::Evaluate(..) | Work::Ready(_) => true,
                Work::Teams(search) => search.step(budget).map_err(score)?,
                Work::Search(search) => search.step(budget).map_err(score)?,
                Work::Tune(steps) => self
                    .tuning
                    .as_mut()
                    .expect("loaded account")
                    .step(steps, budget)
                    .map_err(score)?,
            };
            if !ready {
                *cursor = Some(work);
                return Ok(None);
            }
            match work {
                Work::Ready(value) => {
                    if let Plan::Farming(farming) = plan.borrow_dependent()
                        && matches!(plan.borrow_owner().request, SolverRequest::Schedule { .. })
                    {
                        self.results.schedule = Some(farming.clone());
                    }
                    Ok(value)
                }
                Work::Teams(search) => {
                    let result = search.cancel().map_err(score)?;
                    let value = output(&result)?;
                    self.results.teams =
                        diagnostic::Teams::found(&plan.borrow_owner().request, result);
                    Ok(value)
                }
                Work::Evaluate(builds, scenario) => {
                    output(&scenario.evaluate(builds).map_err(score)?)
                }
                Work::Search(search) => output(&search.cancel().map_err(score)?.best()),
                Work::Tune(steps) => {
                    let mut result = steps.finish().map_err(score)?;
                    let value = output(&result)?;
                    if let wuwakit_schema::TuningResult::Advice { fits, .. } = &mut result {
                        fits.truncate(1);
                    }
                    if let SolverRequest::Tune {
                        instance_id,
                        cost_limit,
                        shortlist,
                    } = plan.borrow_owner().request
                    {
                        self.results.settings = Some((cost_limit, shortlist));
                        self.results.tuning.insert(instance_id, result);
                    }
                    Ok(value)
                }
            }
            .map(Some)
        });
        match next {
            Ok(None) => Ok(false),
            Ok(Some(value)) => {
                self.state = State::Done(value, None);
                Ok(true)
            }
            Err(e) => {
                self.state = State::Idle;
                Err(e)
            }
        }
    }

    /// While running, counts search evaluations or completed Resonator fits.
    pub fn progress(&self) -> Result<JsValue, JsValue> {
        let State::Running(job) = &self.state else {
            return Err(no_job());
        };
        job.with_dependent(|_, cursor| match cursor.as_ref().ok_or_else(no_job)? {
            Work::Evaluate(..) | Work::Ready(_) => output(&0),
            Work::Teams(search) => output(&search.evaluations()),
            Work::Search(search) => output(&search.evaluations()),
            Work::Tune(steps) => output(&steps.completed_fits()),
        })
    }

    pub fn result(&mut self) -> Result<JsValue, JsValue> {
        match &mut self.state {
            State::Done(value, pending) => {
                // Only "keep best" reads the result after cancelling a search.
                if let Some(teams) = pending.take() {
                    self.results.teams = Some(teams);
                }
                Ok(value.clone())
            }
            State::Running(_) => Err(error(InvalidField, "result", "Request still running")),
            State::Idle => Err(no_job()),
        }
    }

    /// Team searches leave their best assignment available through result().
    pub fn cancel(&mut self) -> Result<(), JsValue> {
        if let State::Running(mut job) = std::mem::replace(&mut self.state, State::Idle)
            && let Some(result) = job.with_dependent_mut(|_, cursor| match cursor.take() {
                Some(Work::Teams(search)) => Some(search.cancel()),
                _ => None,
            })
        {
            let result = result.map_err(score)?;
            self.state = State::Done(
                output(&result)?,
                diagnostic::Teams::found(&job.borrow_owner().borrow_owner().request, result),
            );
        }
        Ok(())
    }
}

fn no_job() -> JsValue {
    error(MissingField, "request", "Start a request first")
}

#[cfg(any(test, feature = "parity"))]
#[path = "../tests/parity/fixture.rs"]
pub mod parity;
