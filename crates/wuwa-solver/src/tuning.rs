//! Fixed-slot Echo tuning for the solver.
use wuwakit_schema::{
    EchoItem, StatRoll,
    bundle::{
        echo_tables::{EchoTables, SubstatTiers},
        upgrade_costs::{ExpItem, ExpKind},
    },
    fingerprint,
};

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
    /// Includes the estimated cost of levelling.
    pub shell_credits: u64,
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

/// Use the validated account Echo and matching patch tables. EXP item prices
/// supply the levelling rate independently of the flat fee per tune.
pub fn tune(
    echo: &EchoItem,
    tables: &EchoTables,
    exp_items: &[ExpItem],
    plan: Plan,
) -> Result<Tuning, TuningError> {
    let rarity = echo.rarity.ok_or(InvalidEcho)?;
    let level = echo.level.ok_or(InvalidEcho)?;
    let existing = echo.substats.as_deref().ok_or(InvalidEcho)?;
    let costs = tables
        .costs
        .iter()
        .find(|c| c.rarity_stars == rarity)
        .ok_or(NoTuningData)?;
    let unlocks = &costs.slot_unlock_levels;
    if unlocks.is_empty() || unlocks.len() > 5 {
        return Err(NoTuningData);
    }
    if existing.len() > unlocks.partition_point(|&l| l <= level) {
        return Err(InvalidEcho);
    }
    if existing.len() == unlocks.len() {
        return Err(FullyTuned);
    }
    let slots = match plan {
        Plan::Next => 1,
        Plan::Full => unlocks.len() - existing.len(),
    };
    let target = level.max(unlocks[existing.len() + slots - 1]);
    let estimated_exp = costs
        .exp_per_level
        .get(level as usize..target as usize)
        .ok_or(InvalidEcho)?
        .iter()
        .map(|&x| u64::from(x))
        .sum::<u64>();
    let mut shell_credits = u64::from(costs.shell_credits_per_tune) * slots as u64;
    if estimated_exp > 0 {
        let mut rates = exp_items
            .iter()
            .filter(|item| item.kind == ExpKind::Echo && item.exp_per_item > 0)
            .filter_map(|item| {
                Some((
                    u64::from(item.shell_credits_per_item?),
                    u64::from(item.exp_per_item),
                ))
            });
        let (price, exp) = rates.next().ok_or(NoTuningData)?;
        if rates.any(|(p, e)| p * exp != price * e) {
            return Err(NoTuningData);
        }
        let fee = u128::from(estimated_exp) * u128::from(price);
        if !fee.is_multiple_of(u128::from(exp)) {
            return Err(NoTuningData);
        }
        let fee = u64::try_from(fee / u128::from(exp)).map_err(|_| NoTuningData)?;
        shell_credits = shell_credits.checked_add(fee).ok_or(NoTuningData)?;
    }
    let pool = available(tables, rarity, existing)?;
    let (method, outcomes) = if slots <= 2 {
        (Method::Exact, enumerate(&pool, slots))
    } else {
        // Read the first eight digest bytes as a big-endian integer.
        let digest = fingerprint(echo).ok_or(InvalidEcho)?;
        let seed = u64::from_str_radix(&digest[..16], 16).map_err(|_| InvalidEcho)?;
        (Method::Sampled, sample(&pool, slots, SplitMix64(seed)))
    };
    Ok(Tuning {
        method,
        outcomes,
        level: target,
        tuners: u32::from(costs.tuners_per_tune) * slots as u32,
        estimated_exp,
        shell_credits,
    })
}

type Distribution = Vec<(StatRoll, f64)>;

fn available(
    tables: &EchoTables,
    rarity: u8,
    existing: &[StatRoll],
) -> Result<Vec<Distribution>, TuningError> {
    let mut rows: Vec<&SubstatTiers> = tables
        .substats
        .iter()
        .filter(|r| r.rarity_stars == rarity)
        .collect();
    if rows.len() != TYPES || rows.iter().any(|r| r.odds.is_none()) {
        return Err(NoTuningData);
    }
    rows.sort_unstable_by_key(|r| r.key as u8);
    rows.retain(|r| !existing.iter().any(|s| s.key == r.key));
    if rows.len() + existing.len() != TYPES {
        return Err(InvalidEcho);
    }
    rows.into_iter()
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

fn enumerate(pool: &[Distribution], slots: usize) -> Vec<Outcome> {
    let mut outcomes = Vec::new();
    let n = pool.len();
    let sets = if slots == 1 { n } else { n * (n - 1) / 2 };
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
