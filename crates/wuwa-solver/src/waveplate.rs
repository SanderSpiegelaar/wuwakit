//! Waveplate estimates for one upgrade step in a validated patch bundle.
use std::collections::{BTreeMap, BTreeSet};

use wuwakit_schema::{
    GameDataBundle, MaterialBalance, ValidationCode, ValidationError,
    bundle::{
        entities::Acquisition,
        upgrade_costs::{ExpItem, ExpKind, UpgradeCost, UpgradeTarget},
        yields::ActivityYield,
    },
};

const SHELL_CREDITS: u32 = 2;

#[derive(Debug, PartialEq)]
pub enum Cost {
    Estimated {
        waveplates: u64,
    },
    NotRankable {
        missing_yields: Vec<MaterialBalance>,
        missing_exp: Option<(ExpKind, u32)>,
    },
}

#[derive(Debug, PartialEq)]
pub struct Estimate {
    pub cost: Cost,
    /// Full bill before balances and synthesis, including EXP items and their fees.
    pub requirements: Vec<MaterialBalance>,
    /// Activity ID to whole runs at the bundle's highest sourced SOL3 phase.
    pub runs: BTreeMap<u32, u64>,
    pub also_needed: Vec<MaterialBalance>,
    pub assumed_zero: Vec<u32>,
}

type Counts = BTreeMap<u32, u64>;

fn overflow() -> ValidationError {
    ValidationError {
        code: ValidationCode::InvalidCost,
        path: "upgradeCosts".into(),
        message: "Upgrade cost exceeds the supported range".into(),
    }
}

fn free(bundle: &GameDataBundle, id: u32) -> bool {
    bundle
        .entities
        .items
        .iter()
        .any(|i| i.id == id && matches!(i.acquisition, Acquisition::Free { .. }))
}

fn sources(
    bundle: &GameDataBundle,
    id: u32,
    quantity: u64,
) -> impl Iterator<Item = (&ActivityYield, u64)> {
    bundle.yields.iter().filter_map(move |activity| {
        let drop = activity.drops.iter().find(|d| d.item_id == id)?;
        let rate = drop.expected_quantity_per_run;
        let runs = if rate.fract() == 0. {
            quantity.div_ceil(rate as u64)
        } else {
            (quantity as f64 / rate).ceil() as u64
        };
        Some((activity, runs))
    })
}

fn price(activity: &ActivityYield, runs: u64) -> u128 {
    u128::from(runs) * u128::from(activity.waveplates_per_run)
}

// Counts of owned items, largest first, that cover the need with the least EXP to spare, since EXP
// costs credits. None when the items are not enough.
fn least_waste(items: &[(u64, u64)], need: u64) -> Option<(u64, Vec<u64>)> {
    let (&(exp, stock), rest) = items.split_first()?;
    let fit = stock.min(need / exp);
    let mut best: Option<(u64, Vec<u64>)> = None;
    // shortcut: smaller items replace at most eight of a larger one, which is enough for the game's
    // 1,000, 3,000, 8,000 and 20,000 EXP items. Widen it if a patch adds other sizes.
    for count in (fit.saturating_sub(8)..=stock.min(fit + 1)).rev() {
        let found = match need.checked_sub(count * exp) {
            None | Some(0) => Some((count * exp - need, vec![0; rest.len()])),
            Some(left) => least_waste(rest, left),
        };
        if let Some((waste, mut counts)) = found
            && best.as_ref().is_none_or(|(least, _)| waste < *least)
        {
            counts.insert(0, count);
            best = Some((waste, counts));
            if waste == 0 {
                break;
            }
        }
    }
    best
}

fn add_exp(
    bundle: &GameDataBundle,
    step: &UpgradeCost,
    owned: &Counts,
    bill: &mut Counts,
    assumed: &mut BTreeSet<u32>,
) -> Result<Option<(ExpKind, u32)>, ValidationError> {
    if step.exp == 0 {
        return Ok(None);
    }
    let kind = match step.target {
        UpgradeTarget::WeaponLevel { .. } | UpgradeTarget::WeaponAscension { .. } => {
            ExpKind::Weapon
        }
        _ => ExpKind::Resonator,
    };
    let mut items: Vec<_> = bundle
        .upgrade_costs
        .exp_items
        .iter()
        .filter(|i| i.kind == kind)
        .collect();
    items.sort_by_key(|i| (std::cmp::Reverse(i.exp_per_item), i.item_id));
    let mut use_items = |item: &ExpItem, count: u64| -> Result<(), ValidationError> {
        let qty = bill.entry(item.item_id).or_default();
        *qty = qty.checked_add(count).ok_or_else(overflow)?;
        let fee = count * u64::from(item.shell_credits_per_item.unwrap_or_default());
        let credits = bill.entry(SHELL_CREDITS).or_default();
        *credits = credits.checked_add(fee).ok_or_else(overflow)?;
        Ok(())
    };
    let mut stock = Vec::new();
    for item in &items {
        let have = owned.get(&item.item_id).copied().unwrap_or_else(|| {
            assumed.insert(item.item_id);
            0
        });
        let reserved = step
            .materials
            .iter()
            .find(|m| m.item_id == item.item_id)
            .map_or(0, |m| m.quantity);
        stock.push((u64::from(item.exp_per_item), have.saturating_sub(reserved)));
    }
    if let Some((_, counts)) = least_waste(&stock, step.exp.into()) {
        for (item, count) in items.into_iter().zip(counts) {
            use_items(item, count)?;
        }
        return Ok(None);
    }
    // The owned items are not enough, so use them all.
    let mut remaining = step.exp;
    for (item, (_, count)) in items.iter().zip(stock) {
        use_items(item, count)?;
        remaining -= count as u32 * item.exp_per_item;
    }
    let choice = items
        .into_iter()
        .filter_map(|item| {
            let count = u64::from(remaining.div_ceil(item.exp_per_item));
            let cost = if free(bundle, item.item_id) {
                0
            } else {
                sources(bundle, item.item_id, count)
                    .map(|(activity, runs)| price(activity, runs))
                    .min()?
            };
            Some((cost, count, item))
        })
        .min_by_key(|&(cost, count, i)| (cost, count * u64::from(i.exp_per_item), i.item_id));
    let Some((_, count, item)) = choice else {
        return Ok(Some((kind, remaining)));
    };
    use_items(item, count)?;
    Ok(None)
}

// Each input has one output and recipes are acyclic. Reserve this tier's bill
// before exposing any surplus to its parent, even for an intermediate tier.
fn net(
    id: u32,
    bundle: &GameDataBundle,
    bill: &Counts,
    owned: &Counts,
    assumed: &mut BTreeSet<u32>,
) -> i128 {
    let stock = owned.get(&id).copied().unwrap_or_else(|| {
        assumed.insert(id);
        0
    });
    let mut balance = i128::from(stock) - i128::from(bill.get(&id).copied().unwrap_or_default());
    for recipe in bundle
        .upgrade_costs
        .synthesis
        .iter()
        .filter(|r| r.output_item_id == id)
    {
        let surplus = net(recipe.input_item_id, bundle, bill, owned, assumed).max(0);
        balance += surplus / i128::from(recipe.input_count_per_output);
    }
    balance
}

// Lower-tier drops beyond the bill also pay for higher tiers. Lower each run count while the
// expected drops, balances and synthesis still cover every need.
fn use_surplus(
    bundle: &GameDataBundle,
    bill: &Counts,
    owned: &Counts,
    needs: &[(usize, MaterialBalance)],
    runs: &mut BTreeMap<u32, u64>,
) {
    let covered = |runs: &BTreeMap<u32, u64>| {
        let mut stock = owned.clone();
        for activity in &bundle.yields {
            let count = runs.get(&activity.activity_id).copied().unwrap_or_default();
            for drop in &activity.drops {
                let gain = (count as f64 * drop.expected_quantity_per_run + 1e-9) as u64;
                let have = stock.entry(drop.item_id).or_default();
                *have = have.saturating_add(gain);
            }
        }
        needs
            .iter()
            .all(|(_, n)| net(n.item_id, bundle, bill, &stock, &mut BTreeSet::new()) >= 0)
    };
    for id in runs.keys().copied().collect::<Vec<_>>() {
        let (mut low, mut high) = (0, runs[&id]);
        while low < high {
            let middle = low + (high - low) / 2;
            runs.insert(id, middle);
            if covered(runs) {
                high = middle;
            } else {
                low = middle + 1;
            }
        }
        runs.insert(id, high);
    }
    runs.retain(|_, count| *count > 0);
}

/// Price a bundle step against the player's entered balances without mutating them.
pub fn estimate(
    bundle: &GameDataBundle,
    step: &UpgradeCost,
    balances: &[MaterialBalance],
) -> Result<Estimate, ValidationError> {
    let mut owned = Counts::new();
    for (index, m) in balances.iter().enumerate() {
        if owned.insert(m.item_id, m.quantity).is_some() {
            return Err(ValidationError {
                code: ValidationCode::InvalidField,
                path: format!("balances[{index}].itemId"),
                message: "Duplicate material balance".into(),
            });
        }
    }
    let mut bill: Counts = step
        .materials
        .iter()
        .map(|m| (m.item_id, m.quantity))
        .collect();
    let credits = bill.entry(SHELL_CREDITS).or_default();
    *credits = credits
        .checked_add(step.shell_credits.into())
        .ok_or_else(overflow)?;
    let mut assumed = BTreeSet::new();
    let missing_exp = add_exp(bundle, step, &owned, &mut bill, &mut assumed)?;
    let mut runs = BTreeMap::<u32, u64>::new();
    let mut also_needed = Vec::new();
    let mut missing_yields = Vec::new();
    let mut farmed = Vec::new();
    let mut requirements = Vec::new();
    for (&item_id, &quantity) in &bill {
        if quantity == 0 {
            continue;
        }
        requirements.push(MaterialBalance { item_id, quantity });
        if owned.get(&item_id).is_some_and(|&n| n >= quantity) {
            continue;
        }
        let balance = net(item_id, bundle, &bill, &owned, &mut assumed);
        if balance >= 0 {
            continue;
        }
        let need = MaterialBalance {
            item_id,
            quantity: (-balance) as u64,
        };
        if free(bundle, item_id) {
            also_needed.push(need);
        } else {
            match sources(bundle, item_id, need.quantity).count() {
                0 => missing_yields.push(need),
                n => farmed.push((n, need)),
            }
        }
    }
    // Place materials with one activity first. The others then use runs that are needed anyway.
    farmed.sort_by_key(|(n, need)| (*n, need.item_id));
    let single = farmed.partition_point(|(n, _)| *n == 1);
    for (i, (_, need)) in farmed.iter().enumerate() {
        if i == single {
            use_surplus(bundle, &bill, &owned, &farmed[..single], &mut runs);
        }
        let planned = |a: &ActivityYield| runs.get(&a.activity_id).copied().unwrap_or_default();
        let choice = sources(bundle, need.item_id, need.quantity)
            .map(|(a, count)| (a.activity_id, count.max(planned(a)), planned(a), a))
            .min_by_key(|&(id, count, planned, a)| (price(a, count - planned), id));
        if let Some((id, count, ..)) = choice {
            runs.insert(id, count);
        }
    }
    if single == farmed.len() {
        use_surplus(bundle, &bill, &owned, &farmed, &mut runs);
    }
    let cost = if missing_yields.is_empty() && missing_exp.is_none() {
        let waveplates = bundle
            .yields
            .iter()
            .try_fold(0u64, |sum, activity| {
                let count = runs.get(&activity.activity_id).copied().unwrap_or_default();
                sum.checked_add(count.checked_mul(activity.waveplates_per_run.into())?)
            })
            .ok_or_else(overflow)?;
        Cost::Estimated { waveplates }
    } else {
        Cost::NotRankable {
            missing_yields,
            missing_exp,
        }
    };
    Ok(Estimate {
        cost,
        requirements,
        runs,
        also_needed,
        assumed_zero: assumed.into_iter().collect(),
    })
}
