//! Marginal gains on equipped squads and a budget for the ranked steps.
use super::*;
use crate::search::{current_build, equipped_build, multi::Squad};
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
            if r.ascension < 2 || (i % 2 == 1 && (r.ascension < 3 || !r.minor_nodes[i - 1])) {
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

/// Score each legal next step independently against the weighted current team total.
/// The schedule follows paid ranks only. Free alternatives keep their own bills.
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
    let mut upgrades = Ranking::default();
    let mut gains = Vec::new();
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
        let builds = ids
            .iter()
            .map(|&id| {
                current_build(bundle, snapshot, id).ok_or_else(|| invalid("snapshot.equipment"))
            })
            .collect::<Result<Vec<_>, _>>()?;
        let baseline = scenario.score(&builds)?;
        upgrades.current_dps += baseline * squad.weight;
        for (index, id) in ids.into_iter().enumerate() {
            if !seen.insert(id) {
                return Err(invalid("squads.members"));
            }
            let state = snapshot
                .resonators
                .iter()
                .find(|r| r.resonator_id == id)
                .unwrap();
            let weapon = snapshot.equipped_weapon(id).unwrap();
            for step in &bundle.upgrade_costs.steps {
                let mut r = SolverResonator {
                    forte: SolverForte { ..state.forte },
                    ..*state
                };
                let mut w = SolverWeapon {
                    owner: EquipmentOwner::Equipped(id),
                    ..*weapon
                };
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
                let delta = (scenario.score(&changed)? - baseline) * squad.weight;
                gains.push((id, step, delta));
            }
        }
    }
    if !upgrades.current_dps.is_finite() {
        return Err(invalid("squads.weight"));
    }
    upgrades.blocked.sort_by_key(key);
    gains.sort_by_key(|(id, step, _)| key(&(*id, step.target)));
    let mut paid = Vec::new();
    for (resonator_id, step, delta) in gains {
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
            estimate: estimate(bundle, step, balances).map_err(ScoreError::Invalid)?,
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
    let mut result = Plan {
        upgrades,
        ranking: vec![],
        budget: WaveplateBudget {
            waveplates_per_day,
            days,
            schedule: vec![],
        },
        activities: vec![],
        unavailable: vec![],
    };
    let mut steps = Vec::new();
    for (roi, remaining_waveplates, step, upgrade) in paid {
        result.ranking.push(WaveplateRank {
            rank: result.ranking.len() as u32 + 1,
            action: step.target,
            dps_gain_per60_wp: roi,
            remaining_waveplates,
            deterministic: upgrade.deterministic,
        });
        steps.push((upgrade.resonator_id, step));
        result.upgrades.ranked.push(upgrade);
    }
    schedule(bundle, owned, steps, &mut result).map_err(ScoreError::Invalid)?;
    Ok(result)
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

fn schedule(
    bundle: &GameDataBundle,
    mut owned: Counts,
    steps: Vec<(u32, &UpgradeCost)>,
    result: &mut Plan,
) -> Result<(), ValidationError> {
    let budget = &mut result.budget;
    let mut day = 1;
    let mut remaining = budget.waveplates_per_day;
    let mut previous = Counts::new();
    for (owner, step) in steps {
        let mut last_day = None;
        while day <= budget.days {
            let price = estimate_owned(bundle, step, &owned, &previous)?;
            if matches!(price.cost, Cost::NotRankable { .. }) {
                result.unavailable.push((owner, step.target, price));
                break;
            }
            if price.runs.is_empty() {
                for need in price.also_needed {
                    let stock = owned.entry(need.item_id).or_default();
                    *stock = stock.checked_add(need.quantity).ok_or_else(overflow)?;
                }
                let mut bill: Counts = price
                    .requirements
                    .into_iter()
                    .map(|m| (m.item_id, m.quantity))
                    .collect();
                while let Some((id, quantity)) = bill.pop_first() {
                    consume(bundle, &mut owned, &bill, id, quantity)?;
                }
                break;
            }
            let activity = bundle
                .yields
                .iter()
                .filter(|a| price.runs.contains_key(&a.activity_id))
                .min_by_key(|a| (u32::from(a.waveplates_per_run) > remaining, a.activity_id))
                .ok_or_else(overflow)?;
            let cost = u32::from(activity.waveplates_per_run);
            if cost > remaining {
                if remaining == budget.waveplates_per_day || day == budget.days {
                    return Ok(());
                }
                day += 1;
                remaining = budget.waveplates_per_day;
                continue;
            }
            let done = previous.entry(activity.activity_id).or_default();
            for (id, gain) in drops(activity, 1, *done) {
                let stock = owned.entry(id).or_default();
                *stock = stock.checked_add(gain).ok_or_else(overflow)?;
            }
            *done += 1;
            remaining -= cost;
            if last_day != Some(day) {
                budget.schedule.push(ScheduledUpgrade {
                    day,
                    action: step.target,
                    waveplates: 0,
                });
                result.activities.push(Farming {
                    resonator_id: owner,
                    runs: BTreeMap::new(),
                });
                last_day = Some(day);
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
    Ok(())
}
