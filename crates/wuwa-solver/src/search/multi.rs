//! Conflict-free gear for two or three weighted scenarios.
use super::*;
use std::collections::{BTreeMap, BTreeSet};
use wuwakit_schema::{
    ItemKind, ItemMove, MultiTeamResult, SearchLimits, SquadDiagnostic,
    bundle::resonator_defaults::DefaultScore,
};

const K: usize = 64;
const ECHO_POOL: usize = 12;
const LIMITS: SearchLimits = SearchLimits {
    exhaustive: false,
    shortlist_size: K as u32,
};

/// The scenario supplies the roster. Overrides apply to individual members'
/// floors, cost and item restrictions. Scenario, stage and top are squad-controlled.
pub struct Squad<'a> {
    pub scenario: &'a str,
    pub stage: Option<&'a Enemy>,
    pub weight: f64,
    pub overrides: &'a [(u32, Search<'a>)],
}

struct Team<'a> {
    plan: ScenarioPlan<'a>,
    ids: Vec<u32>,
    weight: f64,
    current: Option<f64>,
    stage_buffs_not_calculated: bool,
}

struct Member<'a> {
    id: u32,
    request: Search<'a>,
    support: bool,
    weapons: Vec<Uuid>,
    list: Vec<Candidate<'a>>,
}

fn items(loadout: &Loadout) -> impl Iterator<Item = Uuid> + '_ {
    std::iter::once(loadout.weapon_instance_id)
        .chain(loadout.echo_instance_ids.iter().flatten().copied())
}

struct Assignment {
    total: f64,
    support: f64,
    dps: [f64; 3],
    picks: [usize; 9],
}

enum Phase {
    Lists { member: usize, weapon: usize },
    Greedy { start: usize, depth: usize },
    Product,
    Infeasible(usize),
    Done,
}

pub struct MultiSearch<'a> {
    bundle: &'a GameDataBundle,
    snapshot: &'a SolverSnapshot,
    teams: Vec<Team<'a>>,
    members: Vec<Member<'a>>,
    // Greedy order. Members stay grouped by team for scoring.
    order: Vec<usize>,
    phase: Phase,
    active: Option<FastSearch<'a>>,
    picks: [usize; 9],
    best: Option<Assignment>,
    evaluations: u64,
    builds: Vec<Build<'a>>,
}

impl<'a> MultiSearch<'a> {
    pub fn new(
        bundle: &'a GameDataBundle,
        snapshot: &'a SolverSnapshot,
        squads: &[Squad<'a>],
    ) -> Result<Self, ScoreError> {
        if !(2..=3).contains(&squads.len()) {
            return Err(invalid("squads", ValidationCode::InvalidField));
        }
        let mut teams = Vec::new();
        let mut members = Vec::new();
        let mut seen = BTreeSet::new();
        let mut ordered: Vec<_> = squads.iter().collect();
        ordered.sort_by(|a, b| {
            b.weight
                .total_cmp(&a.weight)
                .then(a.scenario.cmp(b.scenario))
        });
        for squad in ordered {
            if !squad.weight.is_finite() || squad.weight <= 0. {
                return Err(invalid("squads.weight", ValidationCode::InvalidField));
            }
            let scenario = bundle
                .scenarios
                .iter()
                .find(|s| s.id == squad.scenario)
                .ok_or_else(|| invalid("squads.scenario", ValidationCode::InvalidField))?;
            let mut ids = scenario.resonator_ids.clone();
            ids.sort_unstable();
            if !(1..=3).contains(&ids.len())
                || squad.overrides.iter().enumerate().any(|(i, (id, _))| {
                    !ids.contains(id) || squad.overrides[..i].iter().any(|(other, _)| other == id)
                })
            {
                return Err(invalid("squads.members", ValidationCode::InvalidField));
            }
            for &id in &ids {
                if !seen.insert(id) {
                    return Err(ScoreError::Invalid(ValidationError {
                        code: ValidationCode::DuplicateResonator,
                        path: "squads.members".into(),
                        message: format!("Resonator {id} appears in multiple squads"),
                    }));
                }
                let request = Search {
                    scenario: Some(&scenario.id),
                    stage: squad.stage,
                    top: K,
                    ..squad
                        .overrides
                        .iter()
                        .find(|(other, _)| *other == id)
                        .map(|(_, r)| *r)
                        .unwrap_or_default()
                };
                let run = Run::new(bundle, snapshot, id, &request)?;
                let support = matches!(
                    resonator_default(bundle, id)
                        .map_err(ScoreError::Unsupported)?
                        .score,
                    DefaultScore::StatWeights { .. }
                );
                members.push(Member {
                    id,
                    request,
                    support,
                    weapons: run.weapons.iter().map(|w| w.instance_id).collect(),
                    list: Vec::new(),
                });
            }
            let plan = ScenarioPlan::new(bundle, ids[0], &scenario.id, squad.stage)?
                .with_unlocks(&snapshot.unlocks)
                .for_team();
            let current = ids
                .iter()
                .map(|&id| current_build(bundle, snapshot, id))
                .collect::<Option<Vec<_>>>()
                .map(|builds| plan.score(&builds))
                .transpose()?;
            teams.push(Team {
                plan,
                ids,
                weight: squad.weight,
                stage_buffs_not_calculated: squad.stage.is_some(),
                current,
            });
        }
        Ok(Self {
            bundle,
            snapshot,
            teams,
            order: (0..members.len()).collect(),
            members,
            phase: Phase::Lists {
                member: 0,
                weapon: 0,
            },
            active: None,
            picks: [0; 9],
            best: None,
            evaluations: 0,
            builds: Vec::with_capacity(3),
        })
    }

    pub fn evaluations(&self) -> u64 {
        self.evaluations
    }

    pub fn step(&mut self, budget: usize) -> Result<bool, ScoreError> {
        for _ in 0..budget {
            match self.phase {
                Phase::Lists { member, weapon } => self.shortlist(member, weapon)?,
                Phase::Greedy { start, depth } => self.greedy(start, depth)?,
                Phase::Product => self.product()?,
                Phase::Infeasible(_) | Phase::Done => break,
            }
            self.evaluations += 1;
        }
        Ok(matches!(self.phase, Phase::Infeasible(_) | Phase::Done))
    }

    fn run(&self, index: usize, taken: &[Uuid]) -> Result<Run<'a>, ScoreError> {
        let member = &self.members[index];
        let mut run = Run::new(self.bundle, self.snapshot, member.id, &member.request)?;
        let free = |item| {
            !taken.contains(&item)
                && !self
                    .members
                    .iter()
                    .any(|m| m.id != member.id && m.request.include.contains(&item))
        };
        run.pool.retain(|e| free(e.instance_id));
        run.weapons.retain(|w| free(w.instance_id));
        Ok(run)
    }

    fn shortlist(&mut self, index: usize, weapon: usize) -> Result<(), ScoreError> {
        let member = &self.members[index];
        let Some(&id) = member.weapons.get(weapon) else {
            if member.list.is_empty() {
                // Only an empty, uncut individual search proves a squad impossible.
                self.phase = if self.snapshot.echoes.len() <= ECHO_POOL
                    && self.snapshot.unknown_fields.is_empty()
                    && self
                        .members
                        .iter()
                        .all(|m| m.id == member.id || m.request.include.is_empty())
                {
                    Phase::Infeasible(index)
                } else {
                    Phase::Done
                };
                return Ok(());
            }
            self.members[index].list.sort_by(|a, b| {
                rank_score(b.score)
                    .total_cmp(&rank_score(a.score))
                    .then(a.tie_break().cmp(&b.tie_break()))
            });
            self.phase = if index + 1 == self.members.len() {
                self.consider_current()?;
                self.sort_order();
                Phase::Greedy { start: 0, depth: 0 }
            } else {
                Phase::Lists {
                    member: index + 1,
                    weapon: 0,
                }
            };
            return Ok(());
        };
        if self.active.is_none() {
            let mut run = self.run(index, &[])?;
            run.weapons.retain(|w| w.instance_id == id);
            if run.weapons.is_empty() {
                self.phase = Phase::Lists {
                    member: index,
                    weapon: weapon + 1,
                };
                return Ok(());
            }
            self.active = Some(FastSearch::from_run(run, Some(ECHO_POOL))?);
        }
        if self.active.as_mut().unwrap().step_list()? {
            let mut list = self.active.take().unwrap().into_candidates();
            if self
                .snapshot
                .equipped_weapon(member.id)
                .is_some_and(|w| w.instance_id == id)
                && let Some(current) = self.legal_current(index)?
                && !list.iter().any(|c| c.loadout == current.loadout)
            {
                list.truncate(K - 1);
                list.push(current);
            }
            self.members[index].list.extend(list);
            self.phase = Phase::Lists {
                member: index,
                weapon: weapon + 1,
            };
        }
        Ok(())
    }

    fn legal_current(&self, index: usize) -> Result<Option<Candidate<'a>>, ScoreError> {
        let mut run = self.run(index, &[])?;
        let owner = EquipmentOwner::Equipped(self.members[index].id);
        let Some(weapon) = run.weapons.iter().find(|w| w.owner == owner) else {
            return Ok(None);
        };
        let mut echoes: Vec<_> = run
            .pool
            .iter()
            .copied()
            .filter(|e| e.owner == owner)
            .collect();
        echoes.sort_by_key(|e| (e.slot != Some(1), e.instance_id));
        if run.scorer.baseline.is_none()
            || echoes.len() != run.scorer.equipped
            || echoes.iter().map(|e| e.cost).sum::<u8>() > run.scorer.request.cost_limit
        {
            return Ok(None);
        }
        run.scorer.visit(weapon, &echoes)?;
        Ok(run.scorer.best.pop())
    }

    fn consider_current(&mut self) -> Result<(), ScoreError> {
        if self.teams.iter().any(|t| t.current.is_none()) {
            return Ok(());
        }
        // Zero moves keeps every worn item and the main slot. Their owners are distinct.
        for (member, pick) in self.members.iter().zip(&mut self.picks) {
            let Some(index) = member.list.iter().position(|c| c.moves == 0) else {
                return Ok(());
            };
            *pick = index;
        }
        self.consider()
    }

    // Damage dealers choose first, highest weighted damage first.
    fn sort_order(&mut self) {
        let mut keys = Vec::with_capacity(self.members.len());
        for team in &self.teams {
            for _ in &team.ids {
                let member = &self.members[keys.len()];
                let score = team.weight * f64::from(rank_score(member.list[0].score));
                keys.push((member.support, score));
            }
        }
        self.order.sort_by(|&a, &b| {
            let ((a, x), (b, y)) = (keys[a], keys[b]);
            a.cmp(&b).then(y.total_cmp(&x))
        });
    }

    fn greedy(&mut self, start: usize, depth: usize) -> Result<(), ScoreError> {
        let n = self.members.len();
        let index = self.order[(start + depth) % n];
        if self.active.is_none() {
            let mut taken = [Uuid::nil(); 54];
            let mut len = 0;
            for i in start..start + depth {
                let i = self.order[i % n];
                for item in items(&self.members[i].list[self.picks[i]].loadout) {
                    taken[len] = item;
                    len += 1;
                }
            }
            let taken = &taken[..len];
            let list = &self.members[index].list;
            let free = list
                .iter()
                .position(|c| items(&c.loadout).all(|id| !taken.contains(&id)));
            self.picks[index] = free.unwrap_or(list.len());
            if free.is_none_or(|i| rank_score(list[i].score) < rank_score(list[0].score)) {
                // A conflict can leave only the worn build on the list, even with a full bag.
                let mut run = self.run(index, taken)?;
                run.scorer.request.top = 1;
                if run.weapons.is_empty() {
                    self.next_order(start);
                    return Ok(());
                }
                self.active = Some(FastSearch::from_run(run, Some(ECHO_POOL))?);
            }
        }
        if let Some(search) = &mut self.active {
            if !search.step_list()? {
                return Ok(());
            }
            let list = &mut self.members[index].list;
            let pick = &mut self.picks[index];
            if let Some(candidate) = self.active.take().unwrap().into_candidates().pop()
                && list
                    .get(*pick)
                    .is_none_or(|old| candidate.score > old.score)
            {
                *pick = list.len();
                list.push(candidate);
            }
            if *pick == list.len() {
                self.next_order(start);
                return Ok(());
            }
        }
        if depth + 1 == n {
            self.consider()?;
            self.next_order(start);
        } else {
            self.phase = Phase::Greedy {
                start,
                depth: depth + 1,
            };
        }
        Ok(())
    }

    fn next_order(&mut self, start: usize) {
        let combinations = self
            .members
            .iter()
            .fold(1usize, |p, m| p.saturating_mul(m.list.len()));
        self.phase = if combinations <= 65536 {
            self.picks.fill(0);
            Phase::Product
        } else if start + 1 < self.members.len() {
            Phase::Greedy {
                start: start + 1,
                depth: 0,
            }
        } else {
            Phase::Done
        };
    }

    // Visit small products exactly. Skip the entire suffix on the first shared item.
    fn product(&mut self) -> Result<(), ScoreError> {
        let mut end = self.members.len();
        for (i, member) in self.members.iter().enumerate() {
            let loadout = &member.list[self.picks[i]].loadout;
            if self.members[..i].iter().enumerate().any(|(j, m)| {
                items(&m.list[self.picks[j]].loadout)
                    .any(|id| items(loadout).any(|other| other == id))
            }) {
                end = i + 1;
                break;
            }
            if i + 1 == self.members.len() {
                self.consider()?;
                break;
            }
        }
        for i in (0..end).rev() {
            self.picks[i] += 1;
            if self.picks[i] < self.members[i].list.len() {
                return Ok(());
            }
            self.picks[i] = 0;
        }
        self.phase = Phase::Done;
        Ok(())
    }

    fn consider(&mut self) -> Result<(), ScoreError> {
        let mut result = Assignment {
            total: 0.,
            support: 0.,
            dps: [0.; 3],
            picks: self.picks,
        };
        let mut offset = 0;
        for (i, team) in self.teams.iter().enumerate() {
            self.builds.clear();
            for member in &self.members[offset..offset + team.ids.len()] {
                let candidate = &member.list[self.picks[offset]];
                self.builds.push(candidate.build.clone());
                if member.support {
                    result.support += candidate.score;
                }
                offset += 1;
            }
            result.dps[i] = team.plan.score(&self.builds)?;
            result.total += team.weight * result.dps[i];
        }
        if !result.total.is_finite() || !result.support.is_finite() {
            return Err(invalid("squads.score", ValidationCode::InvalidField));
        }
        if self
            .best
            .as_ref()
            .is_none_or(|old| (result.total, result.support) > (old.total, old.support))
        {
            self.best = Some(result);
        }
        Ok(())
    }

    pub fn finish(mut self) -> Result<MultiTeamResult, ScoreError> {
        while !self.step(usize::MAX)? {}
        self.cancel()
    }

    pub fn cancel(self) -> Result<MultiTeamResult, ScoreError> {
        if let Phase::Infeasible(index) = self.phase {
            let team = self
                .teams
                .iter()
                .find(|t| t.ids.contains(&self.members[index].id))
                .unwrap();
            return Ok(MultiTeamResult::Infeasible {
                team: team.ids.clone(),
            });
        }
        let Some(best) = self.best else {
            return Ok(MultiTeamResult::NothingFoundWithinShortlist {
                search_limits: LIMITS,
            });
        };
        let loadouts: Vec<_> = self
            .members
            .iter()
            .enumerate()
            .map(|(i, m)| keep_slots(self.snapshot, m.list[best.picks[i]].loadout.clone()))
            .collect();
        let mut squads: Vec<_> = self
            .teams
            .into_iter()
            .zip(best.dps)
            .map(|(team, dps)| SquadDiagnostic {
                team: team.ids,
                current_dps: team.current,
                dps_gain_pct: team
                    .current
                    .filter(|&old| old != 0.)
                    .map(|old| (dps - old) / old * 100.),
                optimal_conflict_free_dps: dps,
                stage_buffs_not_calculated: team.stage_buffs_not_calculated,
                bottlenecks: vec![],
                recommended_swaps: vec![],
                search_limits: LIMITS,
            })
            .collect();
        moves(self.snapshot, &loadouts, &mut squads);
        Ok(MultiTeamResult::Found { squads, loadouts })
    }
}

// Diff the final ownership map once. A cross-squad transfer belongs to its recipient.
fn moves(snapshot: &SolverSnapshot, loadouts: &[Loadout], squads: &mut [SquadDiagnostic]) {
    let mut targets = BTreeMap::new();
    for l in loadouts {
        targets.insert(l.weapon_instance_id, (l.resonator_id, None));
        for (i, &id) in l.echo_instance_ids.iter().enumerate() {
            if let Some(id) = id {
                targets.insert(id, (l.resonator_id, Some(i as u8 + 1)));
            }
        }
    }
    let weapons = snapshot
        .weapons
        .iter()
        .map(|w| (w.instance_id, &w.owner, None, ItemKind::Weapon));
    let echoes = snapshot
        .echoes
        .iter()
        .map(|e| (e.instance_id, &e.owner, e.slot, ItemKind::Echo));
    for (instance_id, owner, slot, item_kind) in weapons.chain(echoes) {
        let from = match owner {
            EquipmentOwner::Unknown => None,
            EquipmentOwner::Unequipped => Some(None),
            EquipmentOwner::Equipped(id) => Some(Some(*id)),
        };
        let (to, to_slot) = match targets.get(&instance_id) {
            Some(&(id, slot)) => (Some(id), slot),
            None if item_kind == ItemKind::Weapon => (
                from.flatten()
                    .and_then(|id| displaced_to(snapshot, loadouts, id)),
                None,
            ),
            None => (None, None),
        };
        if from.flatten() == to && slot == to_slot {
            continue;
        }
        let recipient = to.filter(|id| loadouts.iter().any(|l| l.resonator_id == *id));
        if let Some(id) = recipient.or(from.flatten())
            && let Some(squad) = squads.iter_mut().find(|s| s.team.contains(&id))
        {
            squad.recommended_swaps.push(ItemMove {
                instance_id,
                item_kind,
                from,
                to,
                to_slot,
            });
        }
    }
    for squad in squads {
        squad.recommended_swaps.sort_by_key(|m| m.instance_id);
    }
}

// An unused weapon starts a chain, never a cycle. Follow the replacements to its donor.
fn displaced_to(snapshot: &SolverSnapshot, loadouts: &[Loadout], mut id: u32) -> Option<u32> {
    while let Some(l) = loadouts.iter().find(|l| l.resonator_id == id) {
        let replacement = snapshot
            .weapons
            .iter()
            .find(|w| w.instance_id == l.weapon_instance_id)?;
        let EquipmentOwner::Equipped(donor) = replacement.owner else {
            return None;
        };
        id = donor;
    }
    Some(id)
}
