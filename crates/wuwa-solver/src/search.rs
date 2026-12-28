//! Build search over a checked snapshot.
pub mod diagnostic;
mod fast;
pub mod multi;
pub use fast::FastSearch;
#[cfg(not(target_arch = "wasm32"))]
pub use fast::parallel;
use uuid::Uuid;
use wuwakit_formulas::{
    effects::{Build, resonator_default},
    scenario::{ScenarioPlan, ScoreError},
    stats::{BuildStats, Stats},
};
use wuwakit_schema::{
    BuildResult, CurrentBuild, EquipmentOwner, GameDataBundle, Loadout, ResonatorDamage,
    ScenarioResult, SkillDamage, SnapshotRecord, SolverEcho, SolverResonator, SolverSnapshot,
    SolverWeapon,
    StatKey::*,
    UnknownField, ValidationCode, ValidationError,
    bundle::{combat_constants::Enemy, resonator_defaults::ResonatorDefault},
};

#[derive(Clone, Copy)]
pub struct Search<'a> {
    pub scenario: Option<&'a str>,
    pub stage: Option<&'a Enemy>,
    pub cost_limit: u8,
    pub energy_regen_floor_pct: Option<f64>,
    pub crit_rate_floor_pct: Option<f64>,
    pub include: &'a [Uuid],
    pub exclude: &'a [Uuid],
    pub top: usize,
}

impl Default for Search<'_> {
    fn default() -> Self {
        Self {
            scenario: None,
            stage: None,
            cost_limit: 12,
            energy_regen_floor_pct: None,
            crit_rate_floor_pct: None,
            include: &[],
            exclude: &[],
            top: 1,
        }
    }
}

#[derive(Debug, PartialEq)]
pub struct RankedBuild {
    pub loadout: Loadout,
    pub score: f64,
    pub proposed_dps: f64,
    /// Flat keys hold total ATK, HP and DEF changes. Percentages are fractions.
    pub stat_delta: Option<Stats>,
    pub current: Option<CurrentBuild>,
}

#[derive(Debug, PartialEq)]
pub struct SearchResult {
    pub builds: Vec<RankedBuild>,
    pub full_search: bool,
    pub unknown_fields: Vec<UnknownField>,
    pub missing_teammates: Vec<u32>,
}

impl SearchResult {
    pub fn best(&self) -> BuildResult {
        match self.builds.first() {
            Some(b) => BuildResult::Found {
                loadout: b.loadout.clone(),
                proposed_dps: b.proposed_dps,
                current: b.current.clone(),
                shortlist_truncated: !self.full_search,
            },
            None if self.full_search => BuildResult::Infeasible {},
            None => BuildResult::NothingFoundWithinShortlist {},
        }
    }
}

fn diagnostics(snapshot: &SolverSnapshot) -> Vec<UnknownField> {
    let mut fields = snapshot.unknown_fields.clone();
    let mut missing = |record, path: &str| {
        fields.push(UnknownField {
            record,
            path: path.into(),
            code: ValidationCode::MissingField,
        })
    };
    for w in &snapshot.weapons {
        if w.owner == EquipmentOwner::Unknown {
            missing(SnapshotRecord::Weapon(w.instance_id), "equippedBy");
        }
    }
    for e in &snapshot.echoes {
        let record = SnapshotRecord::Echo(e.instance_id);
        match e.owner {
            EquipmentOwner::Unknown => missing(record, "equippedBy"),
            EquipmentOwner::Equipped(_) if e.slot.is_none() => missing(record, "equippedSlot"),
            _ => {}
        }
    }
    fields.sort_by(|a, b| (a.record, &a.path).cmp(&(b.record, &b.path)));
    fields
}

pub(crate) fn current_build<'a>(
    bundle: &'a GameDataBundle,
    snapshot: &'a SolverSnapshot,
    id: u32,
) -> Option<Build<'a>> {
    let state = snapshot.resonators.iter().find(|r| r.resonator_id == id)?;
    let weapon = snapshot.equipped_weapon(id)?;
    equipped_build(bundle, snapshot, state, weapon)
}

pub(crate) fn equipped_build<'a>(
    bundle: &'a GameDataBundle,
    snapshot: &'a SolverSnapshot,
    state: &'a SolverResonator,
    weapon: &'a SolverWeapon,
) -> Option<Build<'a>> {
    let id = state.resonator_id;
    let mut echoes: Vec<_> = snapshot
        .echoes
        .iter()
        .filter(|e| e.owner == EquipmentOwner::Equipped(id))
        .collect();
    // Dropped Echo records have no owner in the snapshot. An empty slot could be theirs.
    if echoes.len() < 5
        && (snapshot
            .echoes
            .iter()
            .any(|e| e.owner == EquipmentOwner::Unknown)
            || snapshot
                .unknown_fields
                .iter()
                .any(|f| matches!(f.record, SnapshotRecord::Echo(_))))
    {
        return None;
    }
    echoes.sort_by_key(|e| (e.slot != Some(1), e.instance_id));
    if echoes.first().is_some_and(|e| e.slot != Some(1)) {
        return None;
    }
    Build::new(bundle, state, weapon, &echoes).ok()
}

// Slots 2 to 5 are interchangeable, so a retained Echo stays where it is worn.
fn keep_slots(snapshot: &SolverSnapshot, mut loadout: Loadout) -> Loadout {
    let owner = EquipmentOwner::Equipped(loadout.resonator_id);
    let [main, others @ ..] = loadout.echo_instance_ids;
    let mut slots = [main, None, None, None, None];
    let mut moved = Vec::new();
    for id in others.into_iter().flatten() {
        let worn = snapshot
            .echoes
            .iter()
            .find(|e| e.instance_id == id && e.owner == owner)
            .and_then(|e| e.slot)
            .and_then(|slot| slots.get_mut(usize::from(slot).checked_sub(1)?))
            .filter(|slot| slot.is_none());
        match worn {
            Some(slot) => *slot = Some(id),
            None => moved.push(id),
        }
    }
    let mut moved = moved.into_iter();
    for slot in &mut slots[1..] {
        if slot.is_none() {
            *slot = moved.next();
        }
    }
    loadout.echo_instance_ids = slots;
    loadout
}

fn sheet(build: &Build<'_>) -> Result<Stats, ScoreError> {
    let final_stats = build.final_stats().map_err(ScoreError::Invalid)?;
    let mut stats = final_stats.stats;
    stats[AtkFlat] = final_stats.atk();
    stats[HpFlat] = final_stats.hp();
    stats[DefFlat] = final_stats.def();
    Ok(stats)
}

fn own_dps(plan: &ScenarioPlan<'_>, builds: &[Build<'_>], id: u32) -> Result<f64, ScoreError> {
    let result = plan.evaluate(builds)?;
    Ok(result
        .resonators
        .iter()
        .find(|r| r.resonator_id == id)
        .expect("target was evaluated")
        .dps)
}

// Visit every subset once, rotating each possible main to the front.
fn subsets<'a>(
    remaining: &[&'a SolverEcho],
    budget: u8,
    chosen: &mut Vec<&'a SolverEcho>,
    visit: &mut impl FnMut(&[&SolverEcho]) -> Result<(), ScoreError>,
) -> Result<(), ScoreError> {
    visit(chosen)?;
    for main in 1..chosen.len() {
        chosen[..=main].rotate_right(1);
        visit(chosen)?;
        chosen[..=main].rotate_left(1);
    }
    if chosen.len() < 5 {
        for (i, echo) in remaining.iter().enumerate() {
            if let Some(left) = budget.checked_sub(echo.cost) {
                chosen.push(echo);
                subsets(&remaining[i + 1..], left, chosen, visit)?;
                chosen.pop();
            }
        }
    }
    Ok(())
}

struct Candidate<'a> {
    build: Build<'a>,
    loadout: Loadout,
    score: f64,
    moves: usize,
}

/// Equal builds can differ in the last bits when stats add up in another order.
fn rank_score(score: f64) -> f32 {
    score as f32
}

impl<'a> Candidate<'a> {
    fn retain(self, best: &mut Vec<Self>, top: usize) {
        let index = best.partition_point(|b| {
            let (old, new) = (rank_score(b.score), rank_score(self.score));
            old > new || (old == new && b.tie_break() < self.tie_break())
        });
        if index < top && best.get(index).is_none_or(|b| b.loadout != self.loadout) {
            if best.len() == top {
                best.pop();
            }
            best.insert(index, self);
        }
    }

    fn tie_break(&self) -> (usize, Uuid, [Option<Uuid>; 5]) {
        (
            self.moves,
            self.loadout.weapon_instance_id,
            self.loadout.echo_instance_ids,
        )
    }
}

fn invalid(path: &str, code: ValidationCode) -> ScoreError {
    ScoreError::Invalid(ValidationError {
        code,
        path: path.into(),
        message: "Invalid search input".into(),
    })
}

fn meets_floor(value: f64, floor: f64) -> bool {
    // A sum that reaches the floor exactly can end just below it.
    value + 1e-9 >= floor
}

struct Constraints {
    er: f64,
    crit: f64,
    required: Option<(u16, u8)>,
}

impl Constraints {
    fn new(
        bundle: &GameDataBundle,
        defaults: &ResonatorDefault,
        request: &Search<'_>,
    ) -> Result<Self, ScoreError> {
        let er = request
            .energy_regen_floor_pct
            .unwrap_or(defaults.energy_regen_floor_pct);
        let crit = request
            .crit_rate_floor_pct
            .unwrap_or(defaults.crit_rate_floor_pct);
        for (path, valid) in [
            ("costLimit", request.cost_limit <= 12),
            ("top", request.top > 0),
            ("energyRegenFloorPct", er.is_finite() && er >= 0.),
            ("critRateFloorPct", crit.is_finite() && crit >= 0.),
        ] {
            if !valid {
                return Err(invalid(path, ValidationCode::InvalidField));
            }
        }
        let required = defaults
            .required_sonata_id
            .map(|set| {
                bundle
                    .entities
                    .sonatas
                    .iter()
                    .find(|s| s.id == set)
                    .and_then(|s| s.piece_thresholds.iter().max())
                    .map(|&n| (set, n))
                    .ok_or_else(|| invalid("requiredSonataId", ValidationCode::MissingPatchData))
            })
            .transpose()?;
        Ok(Self {
            er: er / 100.,
            crit: crit / 100.,
            required,
        })
    }

    fn accepts(&self, stats: &BuildStats<'_>) -> bool {
        meets_floor(stats.stats[EnergyRegen], self.er)
            && meets_floor(stats.stats[CritRate], self.crit)
            && self
                .required
                .is_none_or(|(set, n)| stats.sonatas().any(|s| s.id == set && s.reached(n)))
    }
}

/// A missing gear record makes the answer conditional on the usable inventory.
pub fn exhaustive(
    bundle: &GameDataBundle,
    snapshot: &SolverSnapshot,
    id: u32,
    request: &Search<'_>,
) -> Result<SearchResult, ScoreError> {
    let mut run = Run::new(bundle, snapshot, id, request)?;
    let mut chosen = Vec::with_capacity(5);
    for &weapon in &run.weapons {
        subsets(&run.pool, request.cost_limit, &mut chosen, &mut |echoes| {
            run.scorer.visit(weapon, echoes).map(|_| ())
        })?;
    }
    run.scorer.finish(true)
}

struct Run<'a> {
    pool: Vec<&'a SolverEcho>,
    weapons: Vec<&'a SolverWeapon>,
    scorer: Scorer<'a>,
}

struct Scorer<'a> {
    bundle: &'a GameDataBundle,
    snapshot: &'a SolverSnapshot,
    state: &'a SolverResonator,
    request: Search<'a>,
    constraints: Constraints,
    plan: ScenarioPlan<'a>,
    team: Vec<Build<'a>>,
    missing_teammates: Vec<u32>,
    baseline: Option<(Stats, f64)>,
    equipped: usize,
    best: Vec<Candidate<'a>>,
}

impl<'a> Run<'a> {
    fn new(
        bundle: &'a GameDataBundle,
        snapshot: &'a SolverSnapshot,
        id: u32,
        request: &Search<'a>,
    ) -> Result<Self, ScoreError> {
        let defaults = resonator_default(bundle, id).map_err(ScoreError::Unsupported)?;
        let constraints = Constraints::new(bundle, defaults, request)?;
        let state = snapshot
            .resonators
            .iter()
            .find(|r| r.resonator_id == id)
            .ok_or_else(|| invalid("resonators", ValidationCode::MissingField))?;
        let kit = bundle
            .entities
            .resonators
            .iter()
            .find(|r| r.id == id)
            .ok_or_else(|| invalid("resonatorId", ValidationCode::MissingPatchData))?;
        let name = request.scenario.unwrap_or(&defaults.scenario_id);
        let plan =
            ScenarioPlan::new(bundle, id, name, request.stage)?.with_unlocks(&snapshot.unlocks);
        let scenario = bundle
            .scenarios
            .iter()
            .find(|s| s.id == name)
            .expect("validated scenario");
        let mut team = Vec::with_capacity(scenario.resonator_ids.len());
        let mut missing_teammates = Vec::new();
        for &other in &scenario.resonator_ids {
            if other != id {
                if let Some(build) = current_build(bundle, snapshot, other) {
                    team.push(build);
                } else {
                    missing_teammates.push(other);
                }
            }
        }
        let baseline = if let Some(build) = current_build(bundle, snapshot, id) {
            let stats = sheet(&build)?;
            team.push(build);
            let dps = own_dps(&plan, &team, id)?;
            team.pop();
            Some((stats, dps))
        } else {
            None
        };

        let mut pool: Vec<_> = snapshot
            .echoes
            .iter()
            .filter(|e| !request.exclude.contains(&e.instance_id))
            .collect();
        pool.sort_by_key(|e| e.instance_id);
        let owner = EquipmentOwner::Equipped(id);
        let equipped = snapshot.echoes.iter().filter(|e| e.owner == owner).count();
        let mut best: Vec<Candidate> = Vec::new();
        best.try_reserve_exact(request.top)
            .map_err(|_| invalid("top", ValidationCode::InvalidField))?;
        let mut weapons: Vec<_> = snapshot
            .weapons
            .iter()
            .filter(|weapon| {
                !request.exclude.contains(&weapon.instance_id)
                    && bundle
                        .entities
                        .weapons
                        .iter()
                        .any(|w| w.id == weapon.weapon_id && w.weapon_type == kit.weapon_type)
            })
            .collect();
        weapons.sort_by_key(|w| w.instance_id);
        Ok(Self {
            pool,
            weapons,
            scorer: Scorer {
                bundle,
                snapshot,
                state,
                request: *request,
                constraints,
                plan,
                team,
                missing_teammates,
                baseline,
                equipped,
                best,
            },
        })
    }
}

pub struct BuildSheet {
    pub stats: Stats,
    pub score: f64,
    pub er_shortfall: bool,
    pub crit_shortfall: bool,
    pub skills: Vec<SkillDamage>,
    pub resonators: Vec<ResonatorDamage>,
}

pub struct Comparison {
    pub current: Option<BuildSheet>,
    pub proposed: BuildSheet,
    pub missing_teammates: Vec<u32>,
    pub unknown_fields: Vec<UnknownField>,
}

/// Use the search's baseline, teammate rules and floors for both sides.
pub fn compare<'a>(
    bundle: &'a GameDataBundle,
    snapshot: &'a SolverSnapshot,
    request: &Search<'a>,
    winner: Build<'a>,
) -> Result<Comparison, ScoreError> {
    let id = winner.resonator_id();
    let mut scorer = Run::new(bundle, snapshot, id, request)?.scorer;
    let mut describe = |build| {
        let (build, result) = scorer.detail(build)?;
        let stats = sheet(&build)?;
        Ok::<_, ScoreError>(BuildSheet {
            er_shortfall: !meets_floor(stats[EnergyRegen], scorer.constraints.er),
            crit_shortfall: !meets_floor(stats[CritRate], scorer.constraints.crit),
            stats,
            score: result.score,
            skills: result.skills,
            resonators: result.resonators,
        })
    };
    Ok(Comparison {
        current: current_build(bundle, snapshot, id)
            .map(&mut describe)
            .transpose()?,
        proposed: describe(winner)?,
        missing_teammates: scorer.missing_teammates,
        unknown_fields: diagnostics(snapshot),
    })
}

impl<'a> Scorer<'a> {
    fn gear_complete(&self) -> bool {
        self.snapshot.unknown_fields.iter().all(|f| match f.record {
            SnapshotRecord::Resonator(_) => true,
            SnapshotRecord::Echo(item) | SnapshotRecord::Weapon(item) => {
                self.request.exclude.contains(&item)
            }
        })
    }

    fn score(
        &mut self,
        weapon: &SolverWeapon,
        echoes: &[&SolverEcho],
    ) -> Result<Option<(Build<'a>, f64)>, ScoreError> {
        let build =
            Build::new(self.bundle, self.state, weapon, echoes).map_err(ScoreError::Invalid)?;
        if !self
            .constraints
            .accepts(&build.final_stats().map_err(ScoreError::Invalid)?)
        {
            return Ok(None);
        }
        self.evaluate(build).map(Some)
    }

    fn evaluate(&mut self, build: Build<'a>) -> Result<(Build<'a>, f64), ScoreError> {
        self.team.push(build);
        let score = self.plan.score(&self.team);
        let build = self.team.pop().expect("candidate");
        Ok((build, score?))
    }

    fn detail(&mut self, build: Build<'a>) -> Result<(Build<'a>, ScenarioResult), ScoreError> {
        self.team.push(build);
        let result = self.plan.evaluate(&self.team);
        let build = self.team.pop().expect("candidate");
        Ok((build, result?))
    }

    fn visit(
        &mut self,
        weapon: &SolverWeapon,
        echoes: &[&SolverEcho],
    ) -> Result<Option<f64>, ScoreError> {
        let request = self.request;
        if !request
            .include
            .iter()
            .all(|&item| item == weapon.instance_id || echoes.iter().any(|e| e.instance_id == item))
        {
            return Ok(None);
        }
        let Some((build, score)) = self.score(weapon, echoes)? else {
            return Ok(None);
        };
        let id = self.state.resonator_id;
        let owner = EquipmentOwner::Equipped(id);
        let equipped = self.equipped;
        // Count items changing owners, plus retained Echoes whose slot changes or is unknown.
        let kept = echoes.iter().filter(|e| e.owner == owner).count();
        let moved_main = echoes
            .first()
            .is_some_and(|e| e.owner == owner && e.slot != Some(1));
        let moved_secondary = echoes
            .iter()
            .skip(1)
            .filter(|e| e.owner == owner && matches!(e.slot, None | Some(1)))
            .count();
        let moves = equipped + echoes.len() - 2 * kept
            + usize::from(weapon.owner != owner)
            + usize::from(moved_main)
            + moved_secondary;
        let candidate = Candidate {
            build,
            score,
            moves,
            loadout: Loadout {
                resonator_id: id,
                weapon_instance_id: weapon.instance_id,
                echo_instance_ids: std::array::from_fn(|i| echoes.get(i).map(|e| e.instance_id)),
            },
        };
        candidate.retain(&mut self.best, request.top);
        Ok(Some(score))
    }

    fn finish(self, complete: bool) -> Result<SearchResult, ScoreError> {
        let full_search = complete && self.gear_complete();
        let Self {
            snapshot,
            plan,
            mut team,
            baseline,
            missing_teammates,
            best,
            ..
        } = self;
        let id = self.state.resonator_id;
        let mut builds = Vec::with_capacity(best.len());
        for candidate in best {
            let proposed = sheet(&candidate.build)?;
            team.push(candidate.build);
            let proposed_dps = own_dps(&plan, &team, id)?;
            team.pop();
            builds.push(RankedBuild {
                loadout: keep_slots(snapshot, candidate.loadout),
                score: candidate.score,
                proposed_dps,
                stat_delta: baseline.map(|(current, _)| {
                    let mut delta = proposed;
                    delta -= current;
                    delta
                }),
                current: baseline.map(|(_, current_dps)| CurrentBuild {
                    current_dps,
                    dps_gain_pct: (current_dps != 0.)
                        .then(|| (proposed_dps - current_dps) / current_dps * 100.),
                }),
            });
        }
        Ok(SearchResult {
            builds,
            full_search,
            unknown_fields: diagnostics(snapshot),
            missing_teammates,
        })
    }
}

pub use fast::value;
