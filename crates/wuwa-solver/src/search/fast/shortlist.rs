use super::*;

struct Rated<'a> {
    item: &'a SolverEcho,
    score: f64,
    floor: [f64; 2],
}

pub(super) struct Improve<'a> {
    all: Vec<&'a SolverEcho>,
    rated: Vec<Rated<'a>>,
    limit: usize,
    weapon: usize,
    score: f64,
    pairs: Vec<&'a SolverEcho>,
    base: Option<[&'a SolverEcho; 5]>,
    base_ids: [Option<Uuid>; 5],
    trial: usize,
    initial: bool,
    replacements: [Option<(f64, &'a SolverEcho)>; 5],
}

impl<'a> Improve<'a> {
    pub(super) fn new(pool: &[&'a SolverEcho], limit: usize) -> Self {
        Self {
            all: pool.to_vec(),
            rated: Vec::with_capacity(pool.len()),
            limit,
            weapon: 0,
            score: f64::NEG_INFINITY,
            pairs: Vec::new(),
            base: None,
            base_ids: [None; 5],
            trial: 0,
            initial: false,
            replacements: [None; 5],
        }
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
    }
    // One rating, one initial search node, or one complete replacement.
    pub(super) fn tick(
        &mut self,
        run: &mut Run<'a>,
        cursor: &mut Cursor,
        bounds: &mut Bounds,
        monotone: bool,
    ) -> Result<bool, ScoreError> {
        if let Some(&item) = self.all.get(self.rated.len()) {
            let v = values(item);

            if let Some(weapon) = run.weapons.get(self.weapon) {
                let build = Build::new(run.scorer.bundle, run.scorer.state, weapon, &[item])
                    .map_err(ScoreError::Invalid)?;
                self.score = self.score.max(run.scorer.evaluate(build)?.1);
                self.weapon += 1;
                if self.weapon < run.weapons.len() {
                    return Ok(false);
                }
                self.weapon = 0;
            }
            self.rated.push(Rated {
                item,
                score: self.score,
                floor: [v[CritRate as usize], v[EnergyRegen as usize]],
            });
            self.score = f64::NEG_INFINITY;
            return Ok(false);
        }
        if !self.initial {
            self.select(run);
            self.initial = true;
            *bounds = Bounds::new(run, monotone);
        }
        if cursor.task < run.weapons.len() * (run.pool.len() + 1) {
            cursor.tick(&mut run.scorer, &run.pool, &run.weapons, bounds)?;
            return Ok(false);
        }
        if self.limit < 5 || run.scorer.best.is_empty() {
            return Ok(true);
        }
        let best = &run.scorer.best[0];
        let ids = best.loadout.echo_instance_ids;
        if self.base.is_none() {
            self.base_ids = ids;
            // A partial winner may spend the entire cost budget. Fill its
            // empty slots for trials that exchange an expensive piece too.
            let mut fillers = self
                .rated
                .iter()
                .filter(|r| !ids.contains(&Some(r.item.instance_id)))
                .map(|r| r.item);
            self.base = Some(ids.map(|id| {
                match id {
                    Some(id) => self
                        .all
                        .iter()
                        .copied()
                        .find(|e| e.instance_id == id)
                        .unwrap(),
                    None => fillers.next().unwrap(),
                }
            }));
        }
        let mut slots = self.base.unwrap();
        let singles = self.all.len() * 5;
        let n = self.pairs.len();
        let i = self.trial;
        self.trial += 1;
        if i < singles {
            if slots[i % 5].instance_id == self.all[i / 5].instance_id {
                return Ok(false);
            }
            slots[i % 5] = self.all[i / 5];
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
            slots[a] = self.pairs[x];
            slots[b] = self.pairs[y];
        } else {
            if self.base_ids != ids {
                self.trial = 0;
                self.base = None;
                self.replacements = [None; 5];
                return Ok(false);
            }
            let owner = EquipmentOwner::Equipped(run.scorer.state.resonator_id);
            let req = run.scorer.request;
            let mut chosen: Vec<_> = run
                .pool
                .iter()
                .copied()
                .filter(|e| e.owner == owner || req.include.contains(&e.instance_id))
                .collect();
            for e in slots.into_iter().take(ids.iter().flatten().count()) {
                if !chosen.contains(&e) {
                    chosen.push(e);
                }
            }
            for e in self
                .replacements
                .iter()
                .flatten()
                .map(|&(_, e)| e)
                .chain(run.pool.iter().copied())
            {
                if chosen.len() >= self.limit {
                    break;
                }
                if !chosen.contains(&e) {
                    chosen.push(e);
                }
            }
            run.pool = chosen;
            return Ok(true);
        }
        if slots.iter().map(|e| e.cost).sum::<u8>() > run.scorer.request.cost_limit
            || slots
                .iter()
                .enumerate()
                .any(|(i, e)| slots[..i].contains(e))
        {
            return Ok(false);
        }
        let weapon = run
            .weapons
            .iter()
            .find(|w| w.instance_id == best.loadout.weapon_instance_id)
            .unwrap();
        slots[1..].sort_unstable_by_key(|e| e.instance_id);
        if run.scorer.best.len() > 1
            && run.scorer.best.iter().any(|b| {
                b.loadout.weapon_instance_id == weapon.instance_id
                    && b.loadout.echo_instance_ids == slots.map(|e| Some(e.instance_id))
            })
        {
            return Ok(false);
        }
        if let Some(score) = run.scorer.visit(weapon, &slots)?
            && i < singles
            && self.replacements[i % 5].is_none_or(|(old, _)| score > old)
        {
            self.replacements[i % 5] = Some((score, self.all[i / 5]));
        }
        Ok(false)
    }
}
