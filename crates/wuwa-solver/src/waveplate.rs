//! Waveplate estimates for one upgrade step in a validated patch bundle.
pub mod ranking;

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

pub use wuwakit_schema::waveplate::{Cost, Estimate};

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

fn unsupported_precision() -> ValidationError {
    ValidationError {
        code: ValidationCode::InvalidField,
        path: "yields".into(),
        message: "Unsupported yield precision".into(),
    }
}

fn gcd(mut a: u128, mut b: u128) -> u128 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

// Convert the shortest round-trip decimal of a positive mean to a checked fraction.
fn decimal(value: f64) -> Result<(u128, u128), ValidationError> {
    if !(value > 0. && value.is_finite()) {
        return Ok((0, 1));
    }
    let text = value.to_string();
    let (whole, fraction) = text.split_once('.').unwrap_or((&text, ""));
    let mut numerator = 0u128;
    for digit in whole.bytes().chain(fraction.bytes()) {
        if !digit.is_ascii_digit() {
            return Err(unsupported_precision());
        }
        numerator = numerator
            .checked_mul(10)
            .and_then(|n| n.checked_add(u128::from(digit - b'0')))
            .ok_or_else(unsupported_precision)?;
    }
    let mut denominator = 1u128;
    for _ in fraction.bytes() {
        denominator = denominator
            .checked_mul(10)
            .ok_or_else(unsupported_precision)?;
        if denominator > 10u128.pow(19) {
            return Err(unsupported_precision());
        }
    }
    if numerator == 0 {
        return Err(unsupported_precision());
    }
    let divisor = gcd(numerator, denominator);
    Ok((numerator / divisor, denominator / divisor))
}

// Recover the observed count from the sample mean. For published decimal rates
// that aren't sample ratios, use the shortest matching decimal instead.
fn rate(value: f64, sample: u32) -> Result<(u128, u128), ValidationError> {
    let observed = (value * f64::from(sample)).round();
    if observed > 0. && (observed / f64::from(sample) - value).abs() <= value * f64::EPSILON {
        return Ok((observed as u128, u128::from(sample)));
    }
    for denominator in (0..=19).map(|p| 10u128.pow(p)) {
        let count = (value * denominator as f64).round() as u128;
        if count as f64 / denominator as f64 == value {
            return Ok((count, denominator));
        }
    }
    decimal(value)
}

// Only whole items are spendable. Carry the remainder across days and steps.
fn drops(
    activity: &ActivityYield,
    count: u64,
    previous: u64,
) -> Result<Vec<(u32, u64)>, ValidationError> {
    activity
        .drops
        .iter()
        .map(|drop| {
            let (n, d) = rate(drop.expected_quantity_per_run, activity.sample_size)?;
            let carry = u128::from(previous) * (n % d) % d;
            let gain = u128::from(count).saturating_mul(n).saturating_add(carry) / d;
            Ok((drop.item_id, u64::try_from(gain).unwrap_or(u64::MAX)))
        })
        .collect()
}

fn sources<'a>(
    bundle: &'a GameDataBundle,
    id: u32,
    quantity: u64,
    previous: &Counts,
) -> Result<Vec<(&'a ActivityYield, u64)>, ValidationError> {
    let mut found = Vec::new();
    for activity in &bundle.yields {
        let Some(drop) = activity.drops.iter().find(|d| d.item_id == id) else {
            continue;
        };
        let (n, d) = rate(drop.expected_quantity_per_run, activity.sample_size)?;
        if n == 0 {
            continue;
        }
        let done = previous
            .get(&activity.activity_id)
            .copied()
            .unwrap_or_default();
        let carry = u128::from(done) * (n % d) % d;
        let runs = (u128::from(quantity) * d - carry).div_ceil(n);
        found.push((activity, u64::try_from(runs).unwrap_or(u64::MAX)));
    }
    Ok(found)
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

/// The item kind and amount of EXP that nothing supplies.
type MissingExp = Option<(ExpKind, u32)>;

/// EXP items that cover a step.
#[derive(Clone, Default)]
struct ExpMix<'a> {
    items: Vec<(&'a ExpItem, u64)>,
    /// The activity and runs that drop the missing ones together.
    source: Option<(u32, u64)>,
}

impl ExpMix<'_> {
    fn charge(&self, bill: &mut Counts) -> Result<(), ValidationError> {
        for &(item, count) in &self.items {
            let qty = bill.entry(item.item_id).or_default();
            *qty = qty.checked_add(count).ok_or_else(overflow)?;
            let fee = count
                .checked_mul(item.shell_credits_per_item.unwrap_or_default().into())
                .ok_or_else(overflow)?;
            let credits = bill.entry(SHELL_CREDITS).or_default();
            *credits = credits.checked_add(fee).ok_or_else(overflow)?;
        }
        Ok(())
    }
}

// Every way to pay the step's EXP, cheapest on its own first, and the EXP that nothing supplies.
fn exp_mixes<'a>(
    bundle: &'a GameDataBundle,
    step: &UpgradeCost,
    owned: &Counts,
    previous: &Counts,
    assumed: &mut BTreeSet<u32>,
) -> Result<(Vec<ExpMix<'a>>, MissingExp), ValidationError> {
    if step.exp == 0 {
        return Ok((vec![ExpMix::default()], None));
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
        let items = items.into_iter().zip(counts).collect();
        return Ok((
            vec![ExpMix {
                items,
                source: None,
            }],
            None,
        ));
    }
    // The owned items are not enough, so use them all.
    let mut remaining = step.exp;
    let mut all = Vec::new();
    for (&item, (_, count)) in items.iter().zip(stock) {
        all.push((item, count));
        remaining -= count as u32 * item.exp_per_item;
    }
    let need = u64::from(remaining);
    let mut options = Vec::new();
    for &item in &items {
        let count = u64::from(remaining.div_ceil(item.exp_per_item));
        let cost = if free(bundle, item.item_id) {
            Some(0)
        } else {
            sources(bundle, item.item_id, count, previous)?
                .into_iter()
                .map(|(activity, runs)| price(activity, runs))
                .min()
        };
        if let Some(cost) = cost {
            options.push((cost, vec![(item, count)], None));
        }
    }
    // One run can drop several EXP sizes, so price an activity by their combined EXP.
    for activity in &bundle.yields {
        let done = previous
            .get(&activity.activity_id)
            .copied()
            .unwrap_or_default();
        let mut entries = Vec::new();
        for item in &items {
            let Some(drop) = activity.drops.iter().find(|d| d.item_id == item.item_id) else {
                continue;
            };
            let (n, d) = rate(drop.expected_quantity_per_run, activity.sample_size)?;
            if n > 0 {
                let carry = u128::from(done) * (n % d) % d;
                entries.push((*item, n, d, carry));
            }
        }
        if entries.is_empty() {
            continue;
        }
        let total = |runs: u64| {
            entries.iter().fold(0u128, |sum, &(item, n, d, carry)| {
                let gain = u128::from(runs).saturating_mul(n).saturating_add(carry) / d;
                sum.saturating_add(gain.saturating_mul(u128::from(item.exp_per_item)))
            })
        };
        let mut high = 1u64;
        while total(high) < u128::from(need) && high < u64::MAX {
            high = high.saturating_mul(2);
        }
        let (mut low, mut high) = (1, high);
        while low < high {
            let middle = low + (high - low) / 2;
            if total(middle) >= u128::from(need) {
                high = middle;
            } else {
                low = middle + 1;
            }
        }
        let runs = low;
        let mut stock = Vec::new();
        let mut gained = Vec::new();
        for &(item, n, d, carry) in &entries {
            let gain = u128::from(runs).saturating_mul(n).saturating_add(carry) / d;
            let gain = u64::try_from(gain).unwrap_or(u64::MAX);
            if gain > 0 {
                stock.push((u64::from(item.exp_per_item), gain));
                gained.push(item);
            }
        }
        let Some((_, counts)) = least_waste(&stock, need) else {
            continue;
        };
        let bill: Vec<_> = gained
            .into_iter()
            .zip(counts)
            .filter(|(_, count)| *count > 0)
            .collect();
        let source = Some((activity.activity_id, runs));
        options.push((price(activity, runs), bill, source));
    }
    if options.is_empty() {
        let mix = ExpMix {
            items: all,
            source: None,
        };
        return Ok((vec![mix], Some((kind, remaining))));
    }
    options.sort_by_cached_key(|(cost, bill, _)| {
        let exp: u64 = bill
            .iter()
            .map(|(i, n)| n * u64::from(i.exp_per_item))
            .sum();
        let mut ids: Vec<_> = bill.iter().map(|(i, _)| i.item_id).collect();
        ids.sort_unstable();
        (*cost, exp, ids)
    });
    let mixes = options
        .into_iter()
        .map(|(_, bill, source)| ExpMix {
            items: all.iter().copied().chain(bill).collect(),
            source,
        })
        .collect();
    Ok((mixes, None))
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
    previous: &Counts,
    needs: &[(usize, MaterialBalance)],
    runs: &mut BTreeMap<u32, u64>,
) -> Result<(), ValidationError> {
    let covered = |runs: &BTreeMap<u32, u64>| -> Result<bool, ValidationError> {
        let mut stock = owned.clone();
        for activity in &bundle.yields {
            let count = runs.get(&activity.activity_id).copied().unwrap_or_default();
            if count == 0 {
                continue;
            }
            let done = previous
                .get(&activity.activity_id)
                .copied()
                .unwrap_or_default();
            for (id, gain) in drops(activity, count, done)? {
                let have = stock.entry(id).or_default();
                *have = have.saturating_add(gain);
            }
        }
        Ok(needs
            .iter()
            .all(|(_, n)| net(n.item_id, bundle, bill, &stock, &mut BTreeSet::new()) >= 0))
    };
    for id in runs.keys().copied().collect::<Vec<_>>() {
        let (mut low, mut high) = (0, runs[&id]);
        while low < high {
            let middle = low + (high - low) / 2;
            runs.insert(id, middle);
            if covered(runs)? {
                high = middle;
            } else {
                low = middle + 1;
            }
        }
        runs.insert(id, high);
    }
    runs.retain(|_, count| *count > 0);
    Ok(())
}

/// Price a bundle step against the player's entered balances without mutating them.
pub fn estimate(
    bundle: &GameDataBundle,
    step: &UpgradeCost,
    balances: &[MaterialBalance],
) -> Result<Estimate, ValidationError> {
    estimate_owned(bundle, step, &balances_by_id(balances)?, &Counts::new())
}

fn balances_by_id(balances: &[MaterialBalance]) -> Result<Counts, ValidationError> {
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
    Ok(owned)
}

fn estimate_owned(
    bundle: &GameDataBundle,
    step: &UpgradeCost,
    owned: &Counts,
    previous: &Counts,
) -> Result<Estimate, ValidationError> {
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
    let (mixes, missing_exp) = exp_mixes(bundle, step, owned, previous, &mut assumed)?;
    // Other needs share runs with the EXP, so compare the price of the whole step.
    let mut best: Option<Estimate> = None;
    let mut failed = None;
    for mix in &mixes {
        let mut bill = bill.clone();
        if let Err(error) = mix.charge(&mut bill) {
            failed.get_or_insert(error);
            continue;
        }
        for source in std::iter::once(None).chain(mix.source.map(Some)) {
            match plan(
                bundle,
                &bill,
                owned,
                previous,
                source,
                missing_exp,
                assumed.clone(),
            ) {
                Ok(found) => {
                    if best
                        .as_ref()
                        .is_none_or(|b| waveplates(&found) < waveplates(b))
                    {
                        best = Some(found);
                    }
                }
                Err(error) => {
                    failed.get_or_insert(error);
                }
            }
        }
    }
    best.ok_or_else(|| failed.unwrap_or_else(overflow))
}

/// What the estimate costs. A step without a price sorts last.
fn waveplates(estimate: &Estimate) -> (bool, u64) {
    match estimate.cost {
        Cost::Estimated { waveplates } => (false, waveplates),
        Cost::NotRankable { .. } => (true, 0),
    }
}

// Choose the runs that cover a bill. `source` is an activity to start from.
fn plan(
    bundle: &GameDataBundle,
    bill: &Counts,
    owned: &Counts,
    previous: &Counts,
    source: Option<(u32, u64)>,
    missing_exp: MissingExp,
    mut assumed: BTreeSet<u32>,
) -> Result<Estimate, ValidationError> {
    let mut runs = BTreeMap::<u32, u64>::new();
    let mut also_needed = Vec::new();
    let mut missing_yields = Vec::new();
    let mut farmed = Vec::new();
    let mut requirements = Vec::new();
    for (&item_id, &quantity) in bill {
        if quantity == 0 {
            continue;
        }
        requirements.push(MaterialBalance { item_id, quantity });
        if owned.get(&item_id).is_some_and(|&n| n >= quantity) {
            continue;
        }
        let balance = net(item_id, bundle, bill, owned, &mut assumed);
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
            match sources(bundle, item_id, need.quantity, previous)?.len() {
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
            use_surplus(bundle, bill, owned, previous, &farmed[..single], &mut runs)?;
            if let Some((id, count)) = source {
                let planned = runs.entry(id).or_default();
                *planned = count.max(*planned);
            }
        }
        let planned = |a: &ActivityYield| runs.get(&a.activity_id).copied().unwrap_or_default();
        let choice = sources(bundle, need.item_id, need.quantity, previous)?
            .into_iter()
            .map(|(a, count)| (a.activity_id, count.max(planned(a)), planned(a), a))
            .min_by_key(|&(id, count, planned, a)| (price(a, count - planned), id));
        if let Some((id, count, ..)) = choice {
            runs.insert(id, count);
        }
    }
    // Shared drops from several activities can cover the same bill together.
    use_surplus(bundle, bill, owned, previous, &farmed, &mut runs)?;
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
