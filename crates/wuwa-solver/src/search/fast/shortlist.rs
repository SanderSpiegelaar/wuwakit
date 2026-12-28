use super::*;

struct Rated<'a> {
    item: &'a SolverEcho,
    score: f64,
    floor: [f64; 2],
}

type Slots<'a> = [&'a SolverEcho; 5];

enum Phase {
    Rate { weapon: usize, best: f64 },
    Initial,
    Required { weapon: usize, index: usize },
    Plans { weapon: usize, index: usize },
    Swaps { index: usize },
    Done,
}

mod swaps;
pub(super) use swaps::Swaps;

struct Start<'a> {
    weapon: &'a SolverWeapon,
    slots: Slots<'a>,
    score: f32,
    next: Slots<'a>,
    trial: usize,
    winners: [Option<usize>; 7],
    replacements: [Option<(f64, &'a SolverEcho)>; 5],
}

impl<'a> Start<'a> {
    fn new(weapon: &'a SolverWeapon, slots: Slots<'a>, score: f32) -> Self {
        Self {
            weapon,
            slots,
            score,
            next: slots,
            trial: 0,
            winners: [None; 7],
            replacements: [None; 5],
        }
    }
}

pub(super) struct Improve<'a> {
    all: Vec<&'a SolverEcho>,
    rated: Vec<Rated<'a>>,
    limit: usize,
    pairs: Vec<&'a SolverEcho>,
    pub(super) team_list: bool,
    phase: Phase,
    last_plan: Option<(usize, (u8, u8))>,
    required: Vec<&'a SolverEcho>,
    /// Echoes that can complete two or more required ones.
    fillers: Vec<&'a SolverEcho>,
    free: u32,
    plans: Vec<((u8, u8), Slots<'a>)>,
    starts: Vec<Start<'a>>,
    winners: Vec<Start<'a>>,
    replay: Option<swaps::Replay>,
    visited: std::collections::BTreeSet<(Uuid, [Uuid; 5])>,
}

impl<'a> Improve<'a> {
    pub(super) fn new(pool: &[&'a SolverEcho], limit: usize) -> Self {
        Self {
            all: pool.to_vec(),
            rated: Vec::with_capacity(pool.len()),
            limit,
            pairs: Vec::new(),
            team_list: false,
            last_plan: None,
            phase: Phase::Rate {
                weapon: 0,
                best: f64::NEG_INFINITY,
            },
            required: Vec::new(),
            fillers: Vec::new(),
            free: 0,
            plans: Vec::new(),
            starts: Vec::new(),
            winners: Vec::new(),
            replay: None,
            visited: Default::default(),
        }
    }
    pub(super) fn sets_complete(&self) -> bool {
        matches!(self.phase, Phase::Swaps { .. } | Phase::Done)
    }

    pub(super) fn len(&self) -> usize {
        self.all.len()
    }
    fn select(&mut self, run: &mut Run<'a>) {
        let rated = &mut self.rated;
        let limit = self.limit;
        let owner = EquipmentOwner::Equipped(run.scorer.state.resonator_id);
        let request = run.scorer.request;
        let pinned = |e: &SolverEcho| e.owner == owner || request.include.contains(&e.instance_id);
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
            if selected.len() < limit
                && !selected.iter().any(|e| e.instance_id == r.item.instance_id)
            {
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
        for r in rated.iter() {
            if let Some(helper) = support.next() {
                add(helper);
            }
            add(r);
        }

        for cost in [1, 3, 4] {
            self.pairs.extend(
                rated
                    .iter()
                    .filter(|r| r.item.cost == cost)
                    .take(20)
                    .map(|r| r.item),
            );
            for i in 0..2 {
                let mut floor: Vec<_> = rated
                    .iter()
                    .filter(|r| r.item.cost == cost && r.floor[i] > 0.)
                    .collect();
                floor.sort_by(|a, b| b.floor[i].total_cmp(&a.floor[i]));
                for r in floor.into_iter().take(6) {
                    if !self.pairs.contains(&r.item) {
                        self.pairs.push(r.item);
                    }
                }
            }
        }
        run.pool = selected;
        self.required = self
            .all
            .iter()
            .copied()
            .filter(|e| request.include.contains(&e.instance_id))
            .collect();
        let spent = self.required.iter().map(|e| u32::from(e.cost)).sum::<u32>();
        let budget = u32::from(request.cost_limit).saturating_sub(spent);
        self.free = 5_u32.saturating_sub(self.required.len() as u32).min(budget);
        // At most about a million layouts per weapon. One free slot tries every Echo.
        let cap = match self.free {
            0 | 1 => usize::MAX,
            2 => 600,
            _ => 100,
        };
        let mut lists = Vec::new();
        for cost in [1, 3, 4].into_iter().filter(|&c| u32::from(c) <= budget) {
            let keys: [fn(&Rated) -> f64; 3] = [|r| r.score, |r| r.floor[0], |r| r.floor[1]];
            for key in keys {
                let mut list: Vec<_> = self
                    .rated
                    .iter()
                    .filter(|r| r.item.cost == cost && !self.required.contains(&r.item))
                    .collect();
                list.sort_by(|a, b| key(b).total_cmp(&key(a)));
                lists.push(list);
            }
        }
        // Take the best of each cost by score, Crit Rate and Energy Regen in turn.
        let mut taken = std::collections::HashSet::new();
        for rank in 0..self.rated.len() {
            for r in lists.iter().filter_map(|list| list.get(rank)) {
                if self.fillers.len() < cap && taken.insert(r.item.instance_id) {
                    self.fillers.push(r.item);
                }
            }
        }
    }
    /// One layout per weapon, main slot and set of fillers. The last filler digit means none.
    fn layouts_per_weapon(&self) -> usize {
        if (2..=5).contains(&self.required.len()) {
            5 * (self.fillers.len() + 1).pow(self.free)
        } else {
            0
        }
    }

    fn complete(
        &self,
        mut index: usize,
        weapon: &SolverWeapon,
        scorer: &mut Scorer<'a>,
    ) -> Result<(), ScoreError> {
        let mut slots = [self.required[0]; 5];
        let mut len = self.required.len();
        slots[..len].copy_from_slice(&self.required);
        let main = index % 5;
        index /= 5;
        let mut last = None;
        for _ in 0..self.free {
            let digit = index % (self.fillers.len() + 1);
            index /= self.fillers.len() + 1;
            if let Some(&item) = self.fillers.get(digit) {
                if last.is_some_and(|l| digit <= l) {
                    return Ok(());
                }
                slots[len] = item;
                len += 1;
            }
            last = Some(digit);
        }
        let slots = &mut slots[..len];
        if main >= len || slots.iter().map(|e| e.cost).sum::<u8>() > scorer.request.cost_limit {
            return Ok(());
        }
        slots.swap(0, main);
        slots[1..].sort_unstable_by_key(|e| e.instance_id);
        scorer.visit(weapon, slots).map(|_| ())
    }

    fn plans(&mut self, run: &Run<'a>) -> Result<(), ScoreError> {
        // `complete` already covers these, and generic layouts rarely fit them.
        if self.required.len() > 1 {
            return Ok(());
        }
        use wuwakit_schema::bundle::effects::{Activation, EffectKind, EffectSource};
        let scorer = &run.scorer;
        let id = scorer.state.resonator_id;
        let default = resonator_default(scorer.bundle, id).map_err(ScoreError::Unsupported)?;
        let used = dominance::used_stats(run, default);
        let name = scorer.request.scenario.unwrap_or(&default.scenario_id);
        let scenario = scorer
            .bundle
            .scenarios
            .iter()
            .find(|s| s.id == name)
            .unwrap();
        let mut sets = Vec::new();
        for set in &scorer.bundle.entities.sonatas {
            for &n in &set.piece_thresholds {
                if scorer.constraints.required == Some((set.id, n))
                    || set.entity.effects.iter().any(|e| {
                        matches!(e.source,EffectSource::Sonata{pieces} if pieces==n)
                            && match e.effect {
                                EffectKind::StatBonus { stat, .. } => used.contains(&stat),
                                EffectKind::Unsupported { .. } => false,
                                _ => true,
                            }
                            && (!matches!(
                                e.activation,
                                Activation::Conditional {
                                    default_stacks: 0,
                                    ..
                                }
                            ) || scenario.hits.iter().any(|h| {
                                h.active_buffs.iter().any(|a| {
                                    a.provider_resonator_id == id
                                        && a.effect_id == e.id
                                        && a.stacks > 0
                                })
                            }))
                    })
                {
                    sets.push((set.id, n));
                }
            }
        }
        let mut plans = vec![(0, 0, 0, 0)];
        for (i, &(a, n)) in sets.iter().enumerate() {
            plans.push((a, n, 0, 0));
            for &(b, m) in &sets[..i] {
                if a != b && n + m <= 5 {
                    plans.push((a, n, b, m));
                }
            }
        }
        let mut buckets = std::collections::BTreeMap::new();
        for r in &self.rated {
            for set in [0, r.item.sonata_id] {
                buckets
                    .entry((set, r.item.cost))
                    .or_insert_with(Vec::new)
                    .push(r);
            }
        }
        let triggers = |item: &SolverEcho| {
            scenario.hits.iter().any(|h|h.resonator_id==id && matches!(h.hit,wuwakit_schema::bundle::scenarios::HitReference::MainEcho{echo_id,..} if echo_id==item.echo_id))
        };
        // Use the initial pool for extra pairs on repeated team searches. Keep
        // every floor variant for the per-weapon lists and for infeasible starts.
        let pairs = if self.team_list {
            &run.pool
        } else {
            &self.pairs
        };
        let refill = self.team_list && scorer.request.top == 1 && !scorer.best.is_empty();
        let modes = if refill { 1 } else { 5 };
        let mut cores = std::collections::BTreeSet::new();
        // Try pure score, then favor rolls in either or both floor stats.
        for mode in 0..modes {
            for bucket in buckets.values_mut() {
                let key = |r: &&Rated| {
                    let cr = if mode & 1 != 0 || (mode == 4 && r.item.cost == 4) {
                        r.floor[0]
                    } else {
                        0.
                    };
                    let er = if mode & 2 != 0 || (mode == 4 && r.item.cost == 3) {
                        r.floor[1]
                    } else {
                        0.
                    };
                    cr + er
                };
                bucket.sort_by(|a, b| key(b).total_cmp(&key(a)).then(b.score.total_cmp(&a.score)));
            }
            for &(a, n, b, m) in &plans {
                let groups: [u16; 5] = std::array::from_fn(|i| {
                    if i < usize::from(n) {
                        a
                    } else if i < usize::from(n + m) {
                        b
                    } else {
                        0
                    }
                });
                // Three costs per slot. Equal-set slots are interchangeable.
                for mut code in 0..3_usize.pow(5) {
                    let costs: [u8; 5] = std::array::from_fn(|_| {
                        let v = [1, 3, 4][code % 3];
                        code /= 3;
                        v
                    });
                    if costs.iter().sum::<u8>() > scorer.request.cost_limit
                        || (1..5).any(|i| groups[i] == groups[i - 1] && costs[i] > costs[i - 1])
                    {
                        continue;
                    }
                    let mut slots = [self.all[0]; 5];
                    let mut main = (0, f64::NEG_INFINITY);
                    for i in 0..5 {
                        let Some(r) = buckets.get(&(groups[i], costs[i])).and_then(|items| {
                            items.iter().find(|r| {
                                !slots[..i].iter().any(|p| {
                                    p.instance_id == r.item.instance_id
                                        || (groups[i] != 0
                                            && p.sonata_id == groups[i]
                                            && p.echo_id == r.item.echo_id)
                                })
                            })
                        }) else {
                            break;
                        };
                        slots[i] = r.item;
                        if r.score > main.1 {
                            main = (i, r.score);
                        }
                        // A three-piece activation may require changing three slots at once.
                        // Complete that core with pairs that can cover the remaining floors.
                        if i == 2 && n == 3 && m == 0 && self.required.is_empty() {
                            let mut core = slots;
                            let main_index =
                                core[..3].iter().position(|e| triggers(e)).unwrap_or(main.0);
                            core.swap(0, main_index);
                            if cores.insert([
                                core[0].instance_id,
                                core[1].instance_id,
                                core[2].instance_id,
                            ]) {
                                let spent = costs[..3].iter().sum::<u8>();
                                for (j, &x) in pairs.iter().enumerate() {
                                    if core[..3].contains(&x) {
                                        continue;
                                    }
                                    core[3] = x;
                                    for &y in &pairs[..j] {
                                        if spent + x.cost + y.cost > scorer.request.cost_limit
                                            || core[..3].contains(&y)
                                        {
                                            continue;
                                        }
                                        let mut complete = core;
                                        complete[4] = y;
                                        complete[1..].sort_unstable_by_key(|e| e.instance_id);
                                        self.plans.push(((3, 0), complete));
                                    }
                                }
                            }
                        }
                        if i == 4 {
                            slots.swap(0, main.0);
                            slots[1..].sort_unstable_by_key(|e| e.instance_id);
                            let shape = (n.max(m), n.min(m));
                            // A lower-rated Echo may unlock a scenario hit in the main slot.
                            for j in 1..5 {
                                if triggers(slots[j]) {
                                    let mut other = slots;
                                    other.swap(0, j);
                                    other[1..].sort_unstable_by_key(|e| e.instance_id);
                                    self.plans.push((shape, other));
                                }
                            }
                            self.plans.push((shape, slots));
                        }
                    }
                }
            }
        }
        if let Some(&item) = self.required.first() {
            let mut placed = Vec::new();
            for &(shape, slots) in &self.plans {
                if slots.contains(&item) {
                    placed.push((shape, slots));
                    continue;
                }
                for i in 0..5 {
                    let mut other = slots;
                    other[i] = item;
                    other[1..].sort_unstable_by_key(|e| e.instance_id);
                    placed.push((shape, other));
                }
            }
            self.plans = placed;
        }
        self.plans
            .retain(|(_, s)| s.iter().map(|e| e.cost).sum::<u8>() <= scorer.request.cost_limit);
        self.plans
            .sort_unstable_by_key(|(shape, slots)| (*shape, slots.map(|e| e.instance_id)));
        self.plans.dedup();
        Ok(())
    }
    fn round(&mut self, run: &mut Run<'a>) {
        for mut s in std::mem::take(&mut self.starts) {
            if s.trial > 0 && s.next == s.slots {
                self.winners.push(s);
                continue;
            }
            s.slots = s.next;
            s.trial = 0;
            s.winners = [None; 7];
            s.replacements = [None; 5];
            if self
                .visited
                .insert((s.weapon.instance_id, s.slots.map(|e| e.instance_id)))
            {
                self.starts.push(s);
            }
        }
        if !self.starts.is_empty() {
            self.phase = Phase::Swaps { index: 0 };
            return;
        }
        let owner = EquipmentOwner::Equipped(run.scorer.state.resonator_id);
        let req = run.scorer.request;
        let mut chosen: Vec<_> = run
            .pool
            .iter()
            .copied()
            .filter(|e| e.owner == owner || req.include.contains(&e.instance_id))
            .collect();
        if let Some(best) = run.scorer.best.first() {
            for id in best.loadout.echo_instance_ids.iter().flatten() {
                let item = self
                    .all
                    .iter()
                    .copied()
                    .find(|e| e.instance_id == *id)
                    .unwrap();
                if !chosen.contains(&item) {
                    chosen.push(item);
                }
            }
        }
        self.winners.sort_by(|a, b| b.score.total_cmp(&a.score));
        let best = self.winners.iter().take(3);
        for item in best
            .clone()
            .flat_map(|s| s.slots)
            .chain(best.flat_map(|s| s.replacements.iter().flatten().map(|&(_, item)| item)))
            .chain(run.pool.iter().copied())
        {
            if chosen.len() >= self.limit {
                break;
            }
            if !chosen.contains(&item) {
                chosen.push(item);
            }
        }
        run.pool = chosen;
        self.phase = Phase::Done;
    }

    pub(super) fn tick(
        &mut self,
        run: &mut Run<'a>,
        cursor: &mut Cursor,
        bounds: &mut Bounds,
        monotone: bool,
        swaps: Option<&mut Swaps>,
    ) -> Result<bool, ScoreError> {
        match &mut self.phase {
            Phase::Rate { weapon, best } => {
                let item = self.all[self.rated.len()];
                if let Some(w) = run.weapons.get(*weapon) {
                    let build = Build::new(run.scorer.bundle, run.scorer.state, w, &[item])
                        .map_err(ScoreError::Invalid)?;
                    *best = best.max(run.scorer.evaluate(build)?.1);
                    *weapon += 1;
                    if *weapon < run.weapons.len() {
                        return Ok(false);
                    }
                }
                let v = values(item);
                self.rated.push(Rated {
                    item,
                    score: *best,
                    floor: [v[CritRate as usize], v[EnergyRegen as usize]],
                });
                *weapon = 0;
                *best = f64::NEG_INFINITY;
                if self.rated.len() == self.all.len() {
                    self.select(run);
                    *bounds = Bounds::new(run, monotone);
                    self.phase = Phase::Initial;
                }
            }
            Phase::Initial => {
                if cursor.task < run.weapons.len() * (run.pool.len() + 1) {
                    cursor.tick(&mut run.scorer, &run.pool, &run.weapons, bounds)?;
                } else {
                    if self.limit < 5 || run.weapons.is_empty() {
                        return Ok(true);
                    }
                    self.phase = Phase::Required {
                        weapon: 0,
                        index: 0,
                    };
                }
            }
            Phase::Required { weapon, index } => {
                let (w, i) = (*weapon, *index);
                let layouts = self.layouts_per_weapon();
                if layouts > 0 && w < run.weapons.len() {
                    self.complete(i, run.weapons[w], &mut run.scorer)?;
                    // A single index over all weapons can overflow usize on wasm32.
                    let (weapon, index) = if i + 1 == layouts {
                        (w + 1, 0)
                    } else {
                        (w, i + 1)
                    };
                    self.phase = Phase::Required { weapon, index };
                } else {
                    if let Some(best) = run.scorer.best.first() {
                        let weapon = *run
                            .weapons
                            .iter()
                            .find(|w| w.instance_id == best.loadout.weapon_instance_id)
                            .unwrap();
                        let ids = best.loadout.echo_instance_ids;
                        let mut fillers = self
                            .rated
                            .iter()
                            .filter(|r| !ids.contains(&Some(r.item.instance_id)));
                        let slots = ids.map(|id| match id {
                            Some(id) => self
                                .all
                                .iter()
                                .copied()
                                .find(|e| e.instance_id == id)
                                .unwrap(),
                            None => fillers.next().unwrap().item,
                        });
                        // Swaps start from five Echoes, which can exceed a low cost limit.
                        if slots.iter().map(|e| e.cost).sum::<u8>() <= run.scorer.request.cost_limit
                        {
                            self.starts
                                .push(Start::new(weapon, slots, rank_score(best.score)));
                        }
                    }
                    self.plans(run)?;
                    self.phase = Phase::Plans {
                        weapon: 0,
                        index: 0,
                    };
                }
            }
            Phase::Plans { weapon, index } => {
                if let Some(&(shape, slots)) = self.plans.get(*index) {
                    let w = run.weapons[*weapon];
                    if let Some(score) = run.scorer.visit(w, &slots)? {
                        let score = rank_score(score);
                        let key = (*weapon, shape);
                        if self.last_plan != Some(key) {
                            self.last_plan = Some(key);
                            self.starts.push(Start::new(w, slots, score));
                        } else if score > self.starts.last().unwrap().score {
                            *self.starts.last_mut().unwrap() = Start::new(w, slots, score);
                        }
                    }
                    *index += 1;
                } else {
                    *weapon += 1;
                    *index = 0;
                    if *weapon == run.weapons.len() {
                        self.round(run);
                    }
                }
            }
            Phase::Swaps { index } => {
                let s = &mut self.starts[*index];
                if s.trial == 0
                    && let Some(cache) = &swaps
                {
                    self.replay = Some(cache.prepare(s, &run.scorer, &self.all, &self.pairs));
                }
                if let Some(replay) = &mut self.replay {
                    replay.advance(s, self.all.len(), self.pairs.len());
                }
                if s.tick(&self.all, &self.pairs, &mut run.scorer)? {
                    if let (Some(cache), Some(replay)) = (swaps, self.replay.take()) {
                        cache.record(replay, s, &self.all, &self.pairs);
                    }
                    *index += 1;
                    if *index == self.starts.len() {
                        self.round(run);
                    }
                }
            }
            Phase::Done => return Ok(true),
        }
        Ok(false)
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn parallel(&mut self, run: &mut Run<'a>) -> Result<(), ScoreError> {
        use rayon::prelude::*;
        if let Phase::Required { weapon, index } = self.phase
            && let Some(&w) = run.weapons.get(weapon)
            && self.layouts_per_weapon() > 0
        {
            let total = self.layouts_per_weapon();
            let s = &run.scorer;
            let chunk = (total - index)
                .div_ceil(4 * rayon::current_num_threads())
                .max(1);
            let results: Result<Vec<_>, ScoreError> = (index..total)
                .into_par_iter()
                .step_by(chunk)
                .map(|start| {
                    let mut local =
                        Run::new(s.bundle, s.snapshot, s.state.resonator_id, &s.request)?.scorer;
                    for i in start..(start + chunk).min(total) {
                        self.complete(i, w, &mut local)?;
                    }
                    Ok(local.best)
                })
                .collect();
            for candidate in results?.into_iter().flatten() {
                candidate.retain(&mut run.scorer.best, run.scorer.request.top);
            }
            self.phase = Phase::Required {
                weapon: weapon + 1,
                index: 0,
            };
        }
        while matches!(self.phase, Phase::Swaps { .. }) {
            let s = &run.scorer;
            let results: Result<Vec<_>, ScoreError> = self
                .starts
                .par_iter_mut()
                .map(|start| {
                    let mut local =
                        Run::new(s.bundle, s.snapshot, s.state.resonator_id, &s.request)?.scorer;
                    while !start.tick(&self.all, &self.pairs, &mut local)? {}
                    Ok(local.best)
                })
                .collect();
            for candidate in results?.into_iter().flatten() {
                candidate.retain(&mut run.scorer.best, run.scorer.request.top);
            }
            self.round(run);
        }
        Ok(())
    }
}
impl<'a> Start<'a> {
    fn tick(
        &mut self,
        all: &[&'a SolverEcho],
        pairs: &[&'a SolverEcho],
        scorer: &mut Scorer<'a>,
    ) -> Result<bool, ScoreError> {
        let mut slots = self.slots;
        let singles = all.len() * 5;
        let n = pairs.len();
        let i = self.trial;
        self.trial += 1;
        if i < singles {
            if slots[i % 5].instance_id == all[i / 5].instance_id {
                return Ok(false);
            }
            slots[i % 5] = all[i / 5];
        } else if i < singles + 10 * n * n {
            let offset = i - singles;
            let (a, b) = [
                (0, 1),
                (0, 2),
                (0, 3),
                (0, 4),
                (1, 2),
                (1, 3),
                (1, 4),
                (2, 3),
                (2, 4),
                (3, 4),
            ][offset / (n * n)];
            let x = offset / n % n;
            let y = offset % n;
            if x == y || (a != 0 && x > y) {
                return Ok(false);
            }
            slots[a] = pairs[x];
            slots[b] = pairs[y];
        } else {
            return Ok(true);
        }
        if slots.iter().map(|e| e.cost).sum::<u8>() > scorer.request.cost_limit
            || slots
                .iter()
                .enumerate()
                .any(|(i, e)| slots[..i].contains(e))
        {
            return Ok(false);
        }
        let weapon = self.weapon;
        slots[1..].sort_unstable_by_key(|e| e.instance_id);
        if let Some(score) = scorer.visit(weapon, &slots)? {
            // The global winner uses move and UUID tie breaks. The next
            // start uses ranked score alone, and each replacement raw score.
            if scorer.best.first().is_some_and(|b| {
                b.loadout.weapon_instance_id == weapon.instance_id
                    && b.loadout.echo_instance_ids == slots.map(|e| Some(e.instance_id))
            }) {
                self.winners[5] = Some(i);
            }
            if rank_score(score) > self.score {
                self.winners[6] = Some(i);
                self.score = rank_score(score);
                self.next = slots;
            }
            if i < singles && self.replacements[i % 5].is_none_or(|(old, _)| score > old) {
                self.winners[i % 5] = Some(i);
                self.replacements[i % 5] = Some((score, all[i / 5]));
            }
        }
        Ok(false)
    }
}
