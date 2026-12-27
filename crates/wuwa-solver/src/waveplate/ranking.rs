//! Marginal gains on equipped squads and a budget for the ranked steps.
use super::*;
use crate::search::{equipped_build, multi::Squad};
use wuwakit_formulas::scenario::{ScenarioPlan, ScoreError};
use wuwakit_schema::{
    EquipmentOwner, ScheduledUpgrade, SolverForte, SolverResonator, SolverSnapshot, SolverWeapon,
    WaveplateBudget, WaveplateRank, bundle::entities::Forte as Column,
};

#[derive(Debug, PartialEq)]
pub struct Upgrade {
    pub resonator_id: u32,
    pub action: UpgradeTarget,
    pub gain_pct: Option<f64>,
    pub deterministic: bool,
    pub estimate: Estimate,
}

#[derive(Debug, PartialEq, Default)]
pub struct Ranking {
    pub current_dps: f64,
    pub ranked: Vec<Upgrade>,
    pub free: Vec<Upgrade>,
    /// Missing yields, missing EXP, or a zero DPS denominator.
    pub unranked: Vec<Upgrade>,
    /// Recompute after the prerequisite level, ascension or node is obtained.
    pub blocked: Vec<(u32, UpgradeTarget)>,
}

#[derive(Debug, PartialEq)]
pub struct Farming {
    pub resonator_id: u32,
    pub runs: BTreeMap<u32, u32>,
}

#[derive(Debug, PartialEq)]
pub struct Plan {
    pub upgrades: Ranking,
    pub ranking: Vec<WaveplateRank>,
    pub budget: WaveplateBudget,
    /// Activity IDs and run counts in the same order as budget.schedule.
    pub activities: Vec<Farming>,
    /// Earlier steps can exhaust an unsourced balance.
    pub unavailable: Vec<(u32, UpgradeTarget, Estimate)>,
}

fn invalid(path: &str) -> ScoreError {
    ScoreError::Invalid(ValidationError {
        code: ValidationCode::InvalidField,
        path: path.into(),
        message: "Expected complete equipped squads and positive finite weights".into(),
    })
}

enum Eligibility {
    Skip,
    Blocked,
    Ready,
}

// The bundle contains level/ascension pairs but no Forte or node gates.
// https://wutheringwaves.wiki.gg/wiki/Encore/Combat#Skill_Upgrade
fn apply(
    bundle: &GameDataBundle,
    r: &mut SolverResonator,
    w: &mut SolverWeapon,
    target: UpgradeTarget,
) -> Eligibility {
    use Eligibility::*;
    use UpgradeTarget::*;
    let (field, next, allowed) = match target {
        ResonatorLevel {
            resonator_id,
            to_level,
        } if resonator_id == r.resonator_id => (
            &mut r.level,
            to_level,
            bundle.entities.resonators.iter().any(|k| {
                k.id == resonator_id
                    && k.levels
                        .iter()
                        .any(|l| l.level == to_level && l.ascension == r.ascension)
            }),
        ),
        ResonatorAscension {
            resonator_id,
            to_ascension,
        } if resonator_id == r.resonator_id => (
            &mut r.ascension,
            to_ascension,
            bundle.entities.resonators.iter().any(|k| {
                k.id == resonator_id
                    && k.levels
                        .iter()
                        .any(|l| l.level == r.level && l.ascension == to_ascension)
            }),
        ),
        WeaponLevel {
            weapon_id,
            to_level,
        } if weapon_id == w.weapon_id => (
            &mut w.level,
            to_level,
            bundle.entities.weapons.iter().any(|k| {
                k.id == weapon_id
                    && k.levels
                        .iter()
                        .any(|l| l.level == to_level && l.ascension == w.ascension)
            }),
        ),
        WeaponAscension {
            weapon_id,
            to_ascension,
        } if weapon_id == w.weapon_id => (
            &mut w.ascension,
            to_ascension,
            bundle.entities.weapons.iter().any(|k| {
                k.id == weapon_id
                    && k.levels
                        .iter()
                        .any(|l| l.level == w.level && l.ascension == to_ascension)
            }),
        ),
        Forte {
            resonator_id,
            forte,
            to_level,
        } if resonator_id == r.resonator_id => {
            let field = match forte {
                Column::Normal => &mut r.forte.normal,
                Column::Skill => &mut r.forte.skill,
                Column::Circuit => &mut r.forte.circuit,
                Column::Liberation => &mut r.forte.liberation,
                Column::Intro => &mut r.forte.intro,
            };
            let cap = [1, 1, 3, 4, 6, 8, 10]
                .get(usize::from(r.ascension))
                .copied()
                .unwrap_or(0);
            (field, to_level, to_level <= cap)
        }
        MinorNode {
            resonator_id,
            node_index,
        } if resonator_id == r.resonator_id => {
            let i = usize::from(node_index);
            if r.minor_nodes[i] {
                return Skip;
            }
            const MIN_ASCENSION: [u8; 8] = [3, 5, 2, 4, 2, 4, 3, 5];
            if r.ascension < MIN_ASCENSION[i] || (i % 2 == 1 && !r.minor_nodes[i - 1]) {
                return Blocked;
            }
            r.minor_nodes[i] = true;
            return Ready;
        }
        InherentSkill {
            resonator_id,
            skill_index,
        } if resonator_id == r.resonator_id => {
            let i = usize::from(skill_index);
            if r.inherent_skills[i] {
                return Skip;
            }
            if r.ascension < 2 || (i == 1 && (r.ascension < 4 || !r.inherent_skills[0])) {
                return Blocked;
            }
            r.inherent_skills[i] = true;
            return Ready;
        }
        _ => return Skip,
    };
    if next <= *field {
        return Skip;
    }
    if !allowed || next != *field + 1 {
        return Blocked;
    }
    *field = next;
    Ready
}

fn key((owner, action): &(u32, UpgradeTarget)) -> (u32, u8, u8, u8) {
    use UpgradeTarget::*;
    let (kind, column, level) = match *action {
        ResonatorLevel { to_level, .. } => (0, 0, to_level),
        ResonatorAscension { to_ascension, .. } => (1, 0, to_ascension),
        WeaponLevel { to_level, .. } => (2, 0, to_level),
        WeaponAscension { to_ascension, .. } => (3, 0, to_ascension),
        Forte {
            forte, to_level, ..
        } => (4, forte as u8, to_level),
        MinorNode { node_index, .. } => (5, 0, node_index),
        InherentSkill { skill_index, .. } => (6, 0, skill_index),
    };
    (*owner, kind, column, level)
}

struct Team<'a> {
    scenario: ScenarioPlan<'a>,
    weight: f64,
    members: Vec<Member<'a>>,
}

struct Member<'a> {
    state: SolverResonator,
    weapon: SolverWeapon,
    steps: Vec<&'a UpgradeCost>,
}

fn copy_member(r: &SolverResonator, w: &SolverWeapon) -> (SolverResonator, SolverWeapon) {
    (
        SolverResonator {
            forte: SolverForte { ..r.forte },
            ..*r
        },
        SolverWeapon {
            owner: EquipmentOwner::Equipped(r.resonator_id),
            ..*w
        },
    )
}

/// Report today's marginal gains, then simulate completions on the equipped squads.
pub fn plan(
    bundle: &GameDataBundle,
    snapshot: &SolverSnapshot,
    squads: &[Squad<'_>],
    balances: &[MaterialBalance],
    waveplates_per_day: u32,
    days: u32,
) -> Result<Plan, ScoreError> {
    let owned = balances_by_id(balances).map_err(ScoreError::Invalid)?;
    let mut squads: Vec<_> = squads.iter().collect();
    squads.sort_by_key(|s| s.scenario);
    let mut seen = BTreeSet::new();
    let mut teams = Vec::new();
    for squad in squads {
        if !squad.weight.is_finite() || squad.weight <= 0. {
            return Err(invalid("squads.weight"));
        }
        let mut ids = bundle
            .scenarios
            .iter()
            .find(|s| s.id == squad.scenario)
            .ok_or_else(|| invalid("squads.scenario"))?
            .resonator_ids
            .clone();
        ids.sort_unstable();
        let target = *ids.first().ok_or_else(|| invalid("squads.members"))?;
        let scenario = ScenarioPlan::new(bundle, target, squad.scenario, squad.stage)?
            .with_unlocks(&snapshot.unlocks)
            .for_team();
        let mut members = Vec::new();
        for id in ids {
            if !seen.insert(id) {
                return Err(invalid("squads.members"));
            }
            let state = snapshot
                .resonators
                .iter()
                .find(|r| r.resonator_id == id)
                .ok_or_else(|| invalid("snapshot.equipment"))?;
            let weapon = snapshot
                .equipped_weapon(id)
                .ok_or_else(|| invalid("snapshot.equipment"))?;
            // Skipped steps belong to other equipment or are already complete.
            let steps = bundle
                .upgrade_costs
                .steps
                .iter()
                .filter(|step| {
                    let (mut r, mut w) = copy_member(state, weapon);
                    !matches!(
                        apply(bundle, &mut r, &mut w, step.target),
                        Eligibility::Skip
                    )
                })
                .collect();
            let (state, weapon) = copy_member(state, weapon);
            members.push(Member {
                state,
                weapon,
                steps,
            });
        }
        teams.push(Team {
            scenario,
            weight: squad.weight,
            members,
        });
    }
    let (upgrades, ranking) = rank(bundle, snapshot, &teams, &owned, &Counts::new())?;
    let mut result = Plan {
        upgrades,
        ranking,
        budget: WaveplateBudget {
            waveplates_per_day,
            days,
            schedule: vec![],
        },
        activities: vec![],
        unavailable: vec![],
    };
    schedule(bundle, snapshot, &mut teams, owned, &mut result)?;
    Ok(result)
}

fn rank(
    bundle: &GameDataBundle,
    snapshot: &SolverSnapshot,
    teams: &[Team<'_>],
    owned: &Counts,
    previous: &Counts,
) -> Result<(Ranking, Vec<WaveplateRank>), ScoreError> {
    let mut upgrades = Ranking::default();
    let mut gains = Vec::new();
    for team in teams {
        let builds = team
            .members
            .iter()
            .map(|member| {
                equipped_build(bundle, snapshot, &member.state, &member.weapon)
                    .ok_or_else(|| invalid("snapshot.equipment"))
            })
            .collect::<Result<Vec<_>, _>>()?;
        let baseline = team.scenario.score(&builds)?;
        upgrades.current_dps += baseline * team.weight;
        for (index, member) in team.members.iter().enumerate() {
            let id = member.state.resonator_id;
            for &step in &member.steps {
                let (mut r, mut w) = copy_member(&member.state, &member.weapon);
                match apply(bundle, &mut r, &mut w, step.target) {
                    Eligibility::Skip => continue,
                    Eligibility::Blocked => {
                        upgrades.blocked.push((id, step.target));
                        continue;
                    }
                    Eligibility::Ready => {}
                }
                let mut changed = builds.clone();
                changed[index] = equipped_build(bundle, snapshot, &r, &w)
                    .ok_or_else(|| invalid("upgradeCosts.steps"))?;
                let delta = (team.scenario.score(&changed)? - baseline) * team.weight;
                gains.push((id, step, delta));
            }
        }
    }
    if !upgrades.current_dps.is_finite() {
        return Err(invalid("squads.weight"));
    }
    upgrades.blocked.sort_by_key(key);
    price_upgrades(bundle, upgrades, gains, owned, previous)
}

fn price_upgrades(
    bundle: &GameDataBundle,
    mut upgrades: Ranking,
    mut gains: Vec<(u32, &UpgradeCost, f64)>,
    owned: &Counts,
    previous: &Counts,
) -> Result<(Ranking, Vec<WaveplateRank>), ScoreError> {
    gains.sort_by(|a, b| {
        b.2.total_cmp(&a.2)
            .then_with(|| key(&(a.0, a.1.target)).cmp(&key(&(b.0, b.1.target))))
    });
    // Reserve today's useful free steps before quoting any paid alternative.
    // The simulation spends actual stock only when it completes a step.
    let mut available = owned.clone();
    let mut deferred = Vec::new();
    for (id, step, delta) in gains {
        if delta > 0. && upgrades.current_dps > 0. {
            let estimate =
                estimate_owned(bundle, step, &available, previous).map_err(ScoreError::Invalid)?;
            if matches!(estimate.cost, Cost::Estimated { waveplates: 0 }) {
                spend(bundle, &mut available, &estimate).map_err(ScoreError::Invalid)?;
                upgrades.free.push(Upgrade {
                    resonator_id: id,
                    action: step.target,
                    gain_pct: Some(delta / upgrades.current_dps * 100.),
                    deterministic: true,
                    estimate,
                });
                continue;
            }
        }
        deferred.push((id, step, delta));
    }
    deferred.sort_by_key(|(id, step, _)| key(&(*id, step.target)));
    let mut paid = Vec::new();
    for (resonator_id, step, delta) in deferred {
        let gain_pct = if upgrades.current_dps > 0. {
            Some(delta / upgrades.current_dps * 100.)
        } else {
            None
        };
        let upgrade = Upgrade {
            resonator_id,
            action: step.target,
            gain_pct,
            deterministic: true,
            estimate: estimate_owned(bundle, step, &available, previous)
                .map_err(ScoreError::Invalid)?,
        };
        match (&upgrade.estimate.cost, gain_pct) {
            (Cost::Estimated { waveplates: 0 }, _) => upgrades.free.push(upgrade),
            (Cost::Estimated { waveplates }, Some(gain)) => {
                let remaining_waveplates =
                    u32::try_from(*waveplates).map_err(|_| ScoreError::Invalid(overflow()))?;
                let roi = gain * 60. / f64::from(remaining_waveplates);
                if !roi.is_finite() {
                    return Err(invalid("squads.weight"));
                }
                paid.push((roi, remaining_waveplates, step, upgrade))
            }
            _ => upgrades.unranked.push(upgrade),
        }
    }
    paid.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut ranking = Vec::new();
    for (roi, remaining_waveplates, step, upgrade) in paid {
        ranking.push(WaveplateRank {
            rank: ranking.len() as u32 + 1,
            action: step.target,
            dps_gain_per60_wp: roi,
            remaining_waveplates,
            deterministic: upgrade.deterministic,
        });
        upgrades.ranked.push(upgrade);
    }
    Ok((upgrades, ranking))
}

// Reserve every lower-tier requirement before synthesizing only what is needed.
fn consume(
    bundle: &GameDataBundle,
    owned: &mut Counts,
    bill: &Counts,
    id: u32,
    quantity: u64,
) -> Result<(), ValidationError> {
    let stock = owned.entry(id).or_default();
    let mut left = quantity.saturating_sub(*stock);
    *stock = stock.saturating_sub(quantity);
    if left == 0 {
        return Ok(());
    }
    let mut recipes: Vec<_> = bundle
        .upgrade_costs
        .synthesis
        .iter()
        .filter(|r| r.output_item_id == id)
        .collect();
    recipes.sort_by_key(|r| r.input_item_id);
    for recipe in recipes {
        let input = recipe.input_item_id;
        let available = net(input, bundle, bill, owned, &mut BTreeSet::new()).max(0);
        let ratio = u64::from(recipe.input_count_per_output);
        let make = i128::from(left).min(available / i128::from(ratio)) as u64;
        consume(
            bundle,
            owned,
            bill,
            input,
            make.checked_mul(ratio).ok_or_else(overflow)?,
        )?;
        left -= make;
        if left == 0 {
            return Ok(());
        }
    }
    Err(overflow())
}

fn spend(
    bundle: &GameDataBundle,
    owned: &mut Counts,
    price: &Estimate,
) -> Result<(), ValidationError> {
    for need in &price.also_needed {
        let stock = owned.entry(need.item_id).or_default();
        *stock = stock.checked_add(need.quantity).ok_or_else(overflow)?;
    }
    let mut bill: Counts = price
        .requirements
        .iter()
        .map(|m| (m.item_id, m.quantity))
        .collect();
    while let Some((id, quantity)) = bill.pop_first() {
        consume(bundle, owned, &bill, id, quantity)?;
    }
    Ok(())
}

fn next(upgrades: &Ranking) -> Option<(u32, UpgradeTarget)> {
    upgrades
        .free
        .first()
        .filter(|u| u.gain_pct.is_some_and(|g| g > 0.))
        .or_else(|| upgrades.ranked.first())
        .map(|u| (u.resonator_id, u.action))
}

fn schedule(
    bundle: &GameDataBundle,
    snapshot: &SolverSnapshot,
    teams: &mut [Team<'_>],
    owned: Counts,
    result: &mut Plan,
) -> Result<(), ScoreError> {
    let mut calendar = Calendar {
        day: 1,
        remaining: result.budget.waveplates_per_day,
        owned,
        previous: Counts::new(),
    };
    let mut pending: BTreeSet<_> = result
        .upgrades
        .ranked
        .iter()
        .map(|u| key(&(u.resonator_id, u.action)))
        .collect();
    let mut choice = next(&result.upgrades);
    while let Some((owner, action)) = choice {
        if calendar.day > result.budget.days {
            break;
        }
        let member = teams
            .iter_mut()
            .flat_map(|team| &mut team.members)
            .find(|member| member.state.resonator_id == owner)
            .unwrap();
        let step = member
            .steps
            .iter()
            .find(|step| step.target == action)
            .unwrap();
        if !calendar.complete(bundle, owner, step, result)? {
            break;
        }
        if !matches!(
            apply(bundle, &mut member.state, &mut member.weapon, action),
            Eligibility::Ready
        ) {
            return Err(invalid("upgradeCosts.steps"));
        }
        let (updated, _) = rank(bundle, snapshot, teams, &calendar.owned, &calendar.previous)?;
        choice = next(&updated);
        for u in updated.unranked {
            if pending.remove(&key(&(u.resonator_id, u.action))) {
                result
                    .unavailable
                    .push((u.resonator_id, u.action, u.estimate));
            }
        }
    }
    Ok(())
}

struct Calendar {
    day: u32,
    remaining: u32,
    owned: Counts,
    previous: Counts,
}

impl Calendar {
    fn complete(
        &mut self,
        bundle: &GameDataBundle,
        owner: u32,
        step: &UpgradeCost,
        result: &mut Plan,
    ) -> Result<bool, ScoreError> {
        let budget = &mut result.budget;
        let mut last_day = None;
        loop {
            let price = estimate_owned(bundle, step, &self.owned, &self.previous)
                .map_err(ScoreError::Invalid)?;
            if matches!(price.cost, Cost::NotRankable { .. }) {
                result.unavailable.push((owner, step.target, price));
                return Ok(false);
            }
            if price.runs.is_empty() {
                spend(bundle, &mut self.owned, &price).map_err(ScoreError::Invalid)?;
                return Ok(true);
            }
            let activity = bundle
                .yields
                .iter()
                .filter(|a| price.runs.contains_key(&a.activity_id))
                .min_by_key(|a| {
                    (
                        u32::from(a.waveplates_per_run) > self.remaining,
                        a.activity_id,
                    )
                })
                .ok_or_else(|| ScoreError::Invalid(overflow()))?;
            let cost = u32::from(activity.waveplates_per_run);
            if cost > self.remaining {
                if self.remaining == budget.waveplates_per_day || self.day == budget.days {
                    return Ok(false);
                }
                self.day += 1;
                self.remaining = budget.waveplates_per_day;
                continue;
            }
            let done = self.previous.entry(activity.activity_id).or_default();
            for (id, gain) in drops(activity, 1, *done) {
                let stock = self.owned.entry(id).or_default();
                *stock = stock
                    .checked_add(gain)
                    .ok_or_else(|| ScoreError::Invalid(overflow()))?;
            }
            *done += 1;
            self.remaining -= cost;
            if last_day != Some(self.day) {
                budget.schedule.push(ScheduledUpgrade {
                    day: self.day,
                    action: step.target,
                    waveplates: 0,
                });
                result.activities.push(Farming {
                    resonator_id: owner,
                    runs: BTreeMap::new(),
                });
                last_day = Some(self.day);
            }
            budget.schedule.last_mut().unwrap().waveplates += cost;
            *result
                .activities
                .last_mut()
                .unwrap()
                .runs
                .entry(activity.activity_id)
                .or_default() += 1;
        }
    }
}
