//! Fixed-slot Echo tuning for the solver.
use wuwakit_schema::{
    SolverEcho, StatKey, StatRoll, TuningOdds, TuningOddsPlan, TuningOddsRequest, ValidationCode,
    ValidationError,
    bundle::{
        echo_tables::{EchoCosts, EchoTables, SubstatTiers},
        upgrade_costs::{ExpItem, ExpKind},
    },
};

mod odds;
pub use odds::tuning_odds;

#[cfg(test)]
mod tests;

const DRAWS: usize = 10_000;
const TYPES: usize = 13;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Plan {
    Next,
    Full,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Exact,
    Sampled,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TuningError {
    NoTuningData,
    FullyTuned,
    InvalidEcho,
}
use TuningError::*;

#[derive(Debug)]
pub struct Tuning {
    pub method: Method,
    pub outcomes: Vec<Outcome>,
    pub level: u8,
    pub tuners: u32,
    /// Assumes zero progress towards the next level.
    pub estimated_exp: u64,
    /// Includes the estimated cost of levelling. `None` when the patch has no
    /// consistent price for Echo EXP.
    pub shell_credits: Option<u64>,
}

#[derive(Debug, PartialEq)]
pub struct Outcome {
    rolls: [StatRoll; 5],
    len: usize,
    /// Probability mass for exact outcomes, or 1 / draw count for samples.
    pub probability: f64,
}

impl Outcome {
    /// Newly revealed substats only.
    pub fn rolls(&self) -> &[StatRoll] {
        &self.rolls[..self.len]
    }
}

/// One-based tier and number of possible tiers, even when odds are unknown.
pub fn roll_quality(tables: &EchoTables, rarity: u8, roll: StatRoll) -> Option<(usize, usize)> {
    let row = tables
        .substats
        .iter()
        .find(|r| r.rarity_stars == rarity && r.key == roll.key)?;
    let index = row
        .values
        .iter()
        .position(|v| (v - roll.value).abs() <= 1e-8)?;
    Some((index + 1, row.values.len()))
}

/// Use an Echo of the checked snapshot and matching patch tables. EXP item prices
/// supply the levelling rate independently of the flat fee per tune.
pub fn tune(
    echo: &SolverEcho,
    tables: &EchoTables,
    exp_items: &[ExpItem],
    plan: Plan,
) -> Result<Tuning, TuningError> {
    let SolverEcho { rarity, level, .. } = *echo;
    let existing = &echo.substats[..];
    let costs = tuning_costs(tables, rarity)?;
    let count = existing.len();
    let unlocks = &costs.slot_unlock_levels;
    if count > unlocks.partition_point(|&l| l <= level) {
        return Err(InvalidEcho);
    }
    if count == unlocks.len() {
        return Err(FullyTuned);
    }
    let price = price(costs, exp_items, level, count, plan)?;
    let slots = price.slots;
    let pool = available(tables, rarity, existing)?;
    let (method, outcomes) = if slots <= 2 {
        (Method::Exact, enumerate(&pool, slots))
    } else {
        // Read the first eight digest bytes as a big-endian integer.
        let digest = echo.fingerprint.get(..16).ok_or(InvalidEcho)?;
        let seed = u64::from_str_radix(digest, 16).map_err(|_| InvalidEcho)?;
        (Method::Sampled, sample(&pool, slots, SplitMix64(seed)))
    };
    Ok(Tuning {
        method,
        outcomes,
        level: price.target,
        tuners: price.tuners,
        estimated_exp: price.estimated_exp,
        shell_credits: price.shell_credits,
    })
}

fn tuning_costs(tables: &EchoTables, rarity: u8) -> Result<&EchoCosts, TuningError> {
    let costs = tables
        .costs
        .iter()
        .find(|c| c.rarity_stars == rarity)
        .ok_or(NoTuningData)?;
    let unlocks = &costs.slot_unlock_levels;
    if unlocks.is_empty() || unlocks.len() > 5 {
        return Err(NoTuningData);
    }
    Ok(costs)
}

struct Price {
    slots: usize,
    target: u8,
    tuners: u32,
    estimated_exp: u64,
    shell_credits: Option<u64>,
}

fn price(
    costs: &EchoCosts,
    exp_items: &[ExpItem],
    level: u8,
    count: usize,
    plan: Plan,
) -> Result<Price, TuningError> {
    let unlocks = &costs.slot_unlock_levels;
    let slots = match plan {
        Plan::Next => 1,
        Plan::Full => unlocks.len() - count,
    };
    let target = level.max(unlocks[count + slots - 1]);
    let estimated_exp = costs
        .exp_per_level
        .get(level as usize..target as usize)
        .ok_or(InvalidEcho)?
        .iter()
        .map(|&x| u64::from(x))
        .sum::<u64>();
    let tuning_credits = u64::from(costs.shell_credits_per_tune) * slots as u64;
    let shell_credits = levelling_credits(exp_items, estimated_exp).map(|c| c + tuning_credits);
    Ok(Price {
        slots,
        target,
        tuners: u32::from(costs.tuners_per_tune) * slots as u32,
        estimated_exp,
        shell_credits,
    })
}

fn levelling_credits(exp_items: &[ExpItem], needed: u64) -> Option<u64> {
    if needed == 0 {
        return Some(0);
    }
    let mut rates = exp_items
        .iter()
        .filter(|item| item.kind == ExpKind::Echo && item.exp_per_item > 0)
        .filter_map(|item| {
            Some((
                u64::from(item.shell_credits_per_item?),
                u64::from(item.exp_per_item),
            ))
        });
    let (price, exp) = rates.next()?;
    if rates.any(|(p, e)| p * exp != price * e) {
        return None;
    }
    let fee = needed.checked_mul(price)?;
    fee.is_multiple_of(exp).then(|| fee / exp)
}

type Distribution = Vec<(StatRoll, f64)>;

fn available_rows(
    tables: &EchoTables,
    rarity: u8,
    existing: impl ExactSizeIterator<Item = StatKey> + Clone,
) -> Result<Vec<&SubstatTiers>, TuningError> {
    let mut rows: Vec<&SubstatTiers> = tables
        .substats
        .iter()
        .filter(|r| r.rarity_stars == rarity)
        .collect();
    if rows.len() != TYPES || rows.iter().any(|r| r.odds.is_none()) {
        return Err(NoTuningData);
    }
    rows.sort_unstable_by_key(|r| r.key as u8);
    rows.retain(|r| !existing.clone().any(|key| key == r.key));
    if rows.len() + existing.len() != TYPES {
        return Err(InvalidEcho);
    }
    Ok(rows)
}

fn available(
    tables: &EchoTables,
    rarity: u8,
    existing: &[StatRoll],
) -> Result<Vec<Distribution>, TuningError> {
    available_rows(tables, rarity, existing.iter().map(|s| s.key))?
        .into_iter()
        .map(|row| {
            let weights = &row.odds.as_ref().ok_or(NoTuningData)?.weights;
            let sum = weights.iter().sum::<f64>();
            if sum <= 0. || !sum.is_finite() || weights.len() != row.values.len() {
                return Err(NoTuningData);
            }
            Ok(row
                .values
                .iter()
                .zip(weights)
                .map(|(&value, w)| {
                    (
                        StatRoll {
                            key: row.key,
                            value,
                        },
                        w / sum,
                    )
                })
                .collect())
        })
        .collect()
}

/// Number of unordered draws without replacement (at most 5 from 13).
fn combinations(n: usize, k: usize) -> usize {
    if k > n {
        return 0;
    }
    (0..k).fold(1, |sets, i| sets * (n - i) / (i + 1))
}

fn enumerate(pool: &[Distribution], slots: usize) -> Vec<Outcome> {
    let mut outcomes = Vec::new();
    let n = pool.len();
    let sets = combinations(n, slots);
    for (i, row) in pool.iter().enumerate() {
        for &(first, p) in row {
            let mut rolls = [first; 5];
            if slots == 1 {
                outcomes.push(Outcome {
                    rolls,
                    len: 1,
                    probability: p / sets as f64,
                });
            } else {
                for &(second, q) in pool[i + 1..].iter().flatten() {
                    rolls[1] = second;
                    outcomes.push(Outcome {
                        rolls,
                        len: 2,
                        probability: p * q / sets as f64,
                    });
                }
            }
        }
    }
    outcomes
}

struct SplitMix64(u64);

impl SplitMix64 {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }

    fn index(&mut self, n: u64) -> usize {
        // Reject the incomplete group before reducing modulo n.
        loop {
            let x = self.next();
            if x >= n.wrapping_neg() % n {
                return (x % n) as usize;
            }
        }
    }
}

fn sample(pool: &[Distribution], slots: usize, mut rng: SplitMix64) -> Vec<Outcome> {
    let indices: [usize; TYPES] = std::array::from_fn(|i| i);
    (0..DRAWS)
        .map(|_| {
            let mut order = indices;
            let mut rolls = [pool[0][0].0; 5];
            for i in 0..slots {
                order.swap(i, i + rng.index((pool.len() - i) as u64));
                let row = &pool[order[i]];
                let mut target = (rng.next() >> 11) as f64 / (1_u64 << 53) as f64;
                for &(roll, p) in row {
                    rolls[i] = roll;
                    target -= p;
                    if target < 0. {
                        break;
                    }
                }
            }
            Outcome {
                rolls,
                len: slots,
                probability: 1. / DRAWS as f64,
            }
        })
        .collect()
}
