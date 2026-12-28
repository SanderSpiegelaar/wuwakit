use super::*;
use ValidationCode::{
    DuplicateSubstat, InvalidField, InvalidLevel, MainOnlyStat, MissingPatchData, TooManySubstats,
};

fn issue(code: ValidationCode, path: &str, message: &str) -> ValidationError {
    ValidationError {
        code,
        path: path.into(),
        message: message.into(),
    }
}

fn missing_data() -> ValidationError {
    issue(
        MissingPatchData,
        "echoTables",
        "Five-star Echo tuning data is unavailable.",
    )
}

/// Exact chances of rolling the requested types, regardless of their values.
/// Unlocked slots need not be tuned yet.
pub fn tuning_odds(
    request: &TuningOddsRequest,
    tables: &EchoTables,
    exp_items: &[ExpItem],
) -> Result<TuningOdds, ValidationError> {
    let TuningOddsRequest {
        level,
        current,
        wanted,
    } = request;
    let costs = tuning_costs(tables, 5).map_err(|_| missing_data())?;
    let unlocks = &costs.slot_unlock_levels;
    if usize::from(*level) > costs.exp_per_level.len() {
        return Err(issue(
            InvalidLevel,
            "level",
            "Choose an Echo level from +0 to +25.",
        ));
    }
    let count = current.len();
    if count > unlocks.partition_point(|l| l <= level) {
        return Err(issue(
            TooManySubstats,
            "current",
            "An Echo opens one slot every 5 levels. Check the level or the substats.",
        ));
    }
    if count == unlocks.len() {
        return Err(issue(InvalidField, "current", "All 5 slots are tuned."));
    }
    if wanted.is_empty() {
        return Err(issue(
            InvalidField,
            "wanted",
            "Choose at least one substat you want.",
        ));
    }
    for (keys, path, message) in [
        (
            current,
            "current",
            "This Echo cannot have the same substat twice.",
        ),
        (wanted, "wanted", "Choose each wanted substat only once."),
    ] {
        if keys
            .iter()
            .enumerate()
            .any(|(i, key)| keys[..i].contains(key))
        {
            return Err(issue(DuplicateSubstat, path, message));
        }
    }
    if wanted.iter().any(|key| current.contains(key)) {
        return Err(issue(
            DuplicateSubstat,
            "wanted",
            "This Echo already has that substat.",
        ));
    }
    let k = wanted.len();
    if k > unlocks.len() - count {
        return Err(issue(
            TooManySubstats,
            "wanted",
            "Choose no more substats than there are remaining slots.",
        ));
    }
    let invalid_stat = |path| issue(MainOnlyStat, path, "Choose a valid Echo substat.");
    let pool = available_rows(tables, 5, current.iter().copied()).map_err(|e| match e {
        InvalidEcho => invalid_stat("current"),
        _ => missing_data(),
    })?;
    if wanted
        .iter()
        .any(|key| !pool.iter().any(|row| row.key == *key))
    {
        return Err(invalid_stat("wanted"));
    }

    // Every unordered set of m remaining types is equally likely. Count the
    // sets missing every wanted type, and those containing the whole list.
    let n = pool.len();
    let calculate = |plan| -> Result<TuningOddsPlan, ValidationError> {
        let cost = price(costs, exp_items, *level, count, plan).map_err(|_| missing_data())?;
        let m = cost.slots;
        let sets = combinations(n, m);
        let hits = sets - combinations(n - k, m);
        let all = if m < k { 0 } else { combinations(n - k, m - k) };
        Ok(TuningOddsPlan {
            at_least_one: hits as f64 / sets as f64,
            all: all as f64 / sets as f64,
            tuners: cost.tuners,
            estimated_exp: cost.estimated_exp,
            estimated_shell_credits: cost.shell_credits,
        })
    };
    Ok(TuningOdds {
        next_tune: calculate(Plan::Next)?,
        all_remaining: calculate(Plan::Full)?,
    })
}
