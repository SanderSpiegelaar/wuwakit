use super::*;

struct Rated<'a> {
    item: &'a SolverEcho,
    score: f64,
    floor: [f64; 2],
}

pub(super) fn select<'a>(run: &mut Run<'a>, limit: usize) -> Result<(), ScoreError> {
    let owner = EquipmentOwner::Equipped(run.scorer.state.resonator_id);
    let request = run.scorer.request;
    let pinned = |e: &SolverEcho| e.owner == owner || request.include.contains(&e.instance_id);
    let mut rated = Vec::with_capacity(run.pool.len());
    for &item in &run.pool {
        let mut score = f64::NEG_INFINITY;
        for weapon in &run.weapons {
            let build = Build::new(run.scorer.bundle, run.scorer.state, weapon, &[item])
                .map_err(ScoreError::Invalid)?;
            score = score.max(run.scorer.evaluate(build)?.1);
        }
        let v = values(item);
        rated.push(Rated {
            item,
            score,
            floor: [v[CritRate as usize], v[EnergyRegen as usize]],
        });
    }
    rated.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then(a.item.instance_id.cmp(&b.item.instance_id))
    });
    let mut selected: Vec<_> = rated
        .iter()
        .filter(|r| pinned(r.item))
        .map(|r| r.item)
        .collect();
    // Reserve room for floor specialists and affordable off-slots before
    // filling the remaining places by marginal score.
    let mut add = |r: &Rated<'a>| {
        if selected.len() < limit && !selected.iter().any(|e| e.instance_id == r.item.instance_id) {
            selected.push(r.item);
        }
    };
    if let Some((set, n)) = run.scorer.constraints.required {
        let mut ids = Vec::new();
        for r in rated.iter().filter(|r| r.item.sonata_id == set) {
            if !ids.contains(&r.item.echo_id) {
                add(r);
                ids.push(r.item.echo_id);
                if ids.len() == n as usize {
                    break;
                }
            }
        }
    }
    for r in rated.iter().take(2) {
        add(r);
    }
    for index in 0..2 {
        let mut specialists: Vec<_> = rated.iter().filter(|r| r.floor[index] > 0.).collect();
        specialists.sort_by(|a, b| b.floor[index].total_cmp(&a.floor[index]));
        for r in specialists.into_iter().take(2) {
            add(r);
        }
    }
    for cost in [1, 3, 4] {
        let mut mains = Vec::new();
        let mut sets = Vec::new();
        for r in rated.iter().filter(|r| r.item.cost == cost) {
            if !mains.contains(&r.item.main_stat.key) || !sets.contains(&r.item.sonata_id) {
                add(r);
                mains.push(r.item.main_stat.key);
                sets.push(r.item.sonata_id);
                if sets.len() == 4 {
                    break;
                }
            }
        }
    }
    // Floors can require stacking rolls across all five slots, including
    // pieces with little standalone damage. Split the final places between
    // standalone score and pieces that help satisfy the floors.
    let mut support = rated.iter().filter(|r| r.floor.iter().any(|&v| v > 0.));
    for r in &rated {
        if let Some(helper) = support.next() {
            add(helper);
        }
        add(r);
    }
    run.pool = selected;
    Ok(())
}

// Try each leading main with both floor specialists and high-scoring fillers.
// Only publish a cutoff. Normal enumeration owns every ranked candidate once.
pub(super) fn seed(run: &mut Run<'_>) -> Result<Option<f32>, ScoreError> {
    if run.scorer.request.top != 1 {
        return Ok(None);
    }
    for &weapon in &run.weapons {
        for &main in run.pool.iter().take(12) {
            for floor in [Some(EnergyRegen), Some(CritRate), None] {
                let mut slots = [main; 5];
                let mut len = 1;
                let mut cost = main.cost;
                let limit = run.scorer.request.cost_limit;
                if cost > limit {
                    continue;
                }
                let specialist = floor.and_then(|k| {
                    run.pool
                        .iter()
                        .copied()
                        .filter(|e| e.instance_id != main.instance_id && cost + e.cost <= limit)
                        .max_by(|a, b| values(a)[k as usize].total_cmp(&values(b)[k as usize]))
                });
                for e in specialist.into_iter().chain(run.pool.iter().copied()) {
                    if cost + e.cost + (4 - len as u8) > limit
                        || slots[..len].iter().any(|p| p.instance_id == e.instance_id)
                    {
                        continue;
                    }
                    slots[len] = e;
                    cost += e.cost;
                    len += 1;
                    if len == 5 {
                        break;
                    }
                }
                slots[1..len].sort_unstable_by_key(|e| e.instance_id);
                run.scorer.visit(weapon, &slots[..len])?;
            }
        }
    }
    Ok(run.scorer.best.pop().map(|b| rank_score(b.score)))
}
