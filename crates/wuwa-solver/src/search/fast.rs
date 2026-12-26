use super::*;
use wuwakit_schema::bundle::resonator_defaults::DefaultScore;

// Signed modifiers and resistances above 100% can reverse a stat's effect.
// In that case visit every branch, including ties and floor failures.
fn monotone_damage(bundle: &GameDataBundle, id: u32, request: &Search<'_>) -> bool {
    use wuwakit_schema::bundle::effects::{EffectKind::*, EffectValue};
    let entities = &bundle.entities;
    let positive = |amount: EffectValue| match amount {
        EffectValue::Fixed { value } => value >= 0.,
        EffectValue::Passive { .. } => true,
    };
    let effects = entities
        .resonators
        .iter()
        .map(|r| &r.entity)
        .chain(entities.weapons.iter().map(|w| &w.entity))
        .chain(entities.echoes.iter().map(|e| &e.entity))
        .chain(entities.sonatas.iter().map(|s| &s.entity));
    let safe_enemy = |enemy: &Enemy| {
        enemy.resistances_pct.values().all(|&r| r <= 100.)
            && enemy.enemy_base_def.is_none_or(|d| d >= 0.)
    };
    let kit = entities
        .resonators
        .iter()
        .find(|r| r.id == id)
        .expect("checked Resonator");
    request.stage.map_or_else(
        || bundle.combat_constants.enemies.iter().all(safe_enemy),
        safe_enemy,
    ) && kit.levels.iter().all(|l| {
        l.crit_dmg_pct >= 100.
            && l.crit_rate_pct >= 0.
            && l.base_atk_points >= 0.
            && l.base_def_points >= 0.
            && l.base_hp_points >= 0.
            && l.energy_regen_pct >= 0.
    }) && kit.minor_nodes.iter().all(|stat| stat.value >= 0.)
        && kit
            .hits
            .iter()
            .chain(
                entities
                    .echoes
                    .iter()
                    .flat_map(|e| e.hits_by_rarity.values().flatten()),
            )
            .flat_map(|h| &h.levels)
            .all(|l| l.multiplier_pct >= 0. && l.flat_points >= 0.)
        && entities.weapons.iter().all(|w| {
            w.passive_values_by_rank
                .iter()
                .flatten()
                .all(|p| p.value >= 0.)
                && w.levels
                    .iter()
                    .all(|l| l.base_atk_points >= 0. && l.secondary_stat.value >= 0.)
        })
        && effects.flat_map(|e| &e.effects).all(|e| match e.effect {
            StatBonus { amount, .. }
            | DamageBonus {
                amount_pct: amount, ..
            }
            | Deepen {
                amount_pct: amount, ..
            } => positive(amount),
            MultiplierIncrease { amount_pct, .. } | CritDmg { amount_pct, .. } => amount_pct >= 0.,
            DefIgnore { .. } | ExtraHits { .. } | CritOverflow { .. } | Unsupported { .. } => true,
        })
}

fn profile(e: &SolverEcho) -> (u32, u16, u8, u8, u8, u8) {
    (
        e.echo_id,
        e.sonata_id,
        e.cost,
        e.rarity,
        e.level,
        e.main_stat.key as u8,
    )
}

fn covers(a: &SolverEcho, b: &SolverEcho) -> bool {
    b.substats.iter().all(|r| {
        a.substats
            .iter()
            .any(|s| s.key == r.key && s.value >= r.value)
    })
}

// A replacement can shift the ID-sorted off-slots. Require every shifted slot
// to improve componentwise too, preserving addition order even at a floor.
fn prune(pool: &mut Vec<&SolverEcho>, owner: &EquipmentOwner, request: &Search<'_>) {
    let needed = request.top.saturating_add(4);
    let mut kept = 0;
    for i in 0..pool.len() {
        let echo = pool[i];
        let mut count = 0;
        if &echo.owner != owner && !request.include.contains(&echo.instance_id) {
            let mut next = echo;
            for &prior in pool[..kept].iter().rev() {
                if profile(prior) != profile(echo) || !covers(prior, next) {
                    break;
                }
                next = prior;
                if !covers(echo, prior) {
                    count += 1;
                    // Four better copies might be occupied. Each remaining
                    // replacement must beat this build even on a rounded tie.
                    if count >= needed {
                        break;
                    }
                }
            }
        }
        if count < needed {
            pool[kept] = echo;
            kept += 1;
        }
    }
    pool.truncate(kept);
}

struct Mains<'a> {
    items: Vec<&'a SolverEcho>,
    upper: Option<SolverEcho>,
}

fn upper(items: &[&SolverEcho]) -> SolverEcho {
    let e = items[0];
    let mut bound = SolverEcho {
        instance_id: e.instance_id,
        echo_id: e.echo_id,
        sonata_id: e.sonata_id,
        cost: e.cost,
        rarity: e.rarity,
        level: e.level,
        main_stat: e.main_stat,
        second_main_stat: e.second_main_stat,
        substats: Vec::new(),
        owner: EquipmentOwner::Unequipped,
        fingerprint: String::new(),
        slot: e.slot,
    };
    for roll in items.iter().flat_map(|e| &e.substats) {
        if let Some(best) = bound.substats.iter_mut().find(|r| r.key == roll.key) {
            best.value = best.value.max(roll.value);
        } else {
            bound.substats.push(*roll);
        }
    }
    bound
}

/// Each branch fixes the weapon and up to four ID-ordered off-slots.
/// Only the main's rolls vary, so the bound keeps every set and hit effect.
#[derive(Default)]
struct Cursor {
    task: usize,
    off: [usize; 4],
    len: usize,
    main: usize,
    bounded: bool,
}

impl Cursor {
    fn advance(&mut self, n: usize, descend: bool) {
        self.main = 0;
        self.bounded = false;
        if descend && self.len < 4 {
            let start = if self.len == 0 {
                0
            } else {
                self.off[self.len - 1] + 1
            };
            if start < n {
                self.off[self.len] = start;
                self.len += 1;
                return;
            }
        }
        while self.len > 0 {
            self.off[self.len - 1] += 1;
            if self.off[self.len - 1] < n {
                return;
            }
            self.len -= 1;
        }
        self.task += 1;
    }

    fn tick<'a>(
        &mut self,
        scorer: &mut Scorer<'a>,
        pool: &[&SolverEcho],
        weapons: &[&SolverWeapon],
        groups: &[Mains<'_>],
    ) -> Result<(), ScoreError> {
        let weapon = weapons[self.task / (groups.len() + 1)];
        let Some(group) = groups.get(self.task % (groups.len() + 1)) else {
            scorer.visit(weapon, &[])?;
            self.task += 1;
            return Ok(());
        };
        let mut slots = [group.items[0]; 5];
        let mut cost = slots[0].cost;
        for (i, &index) in self.off[..self.len].iter().enumerate() {
            slots[i + 1] = pool[index];
            cost += pool[index].cost;
        }
        let limit = scorer.request.cost_limit;
        if cost > limit {
            self.advance(pool.len(), false);
            return Ok(());
        }
        let echoes = &mut slots[..=self.len];
        if !self.bounded
            && let Some(bound) = &group.upper
        {
            echoes[0] = bound;
            self.bounded = true;
            if let Some((_, score)) = scorer.score(weapon, echoes)?
                && (scorer.best.len() < scorer.request.top
                    || rank_score(score) >= rank_score(scorer.best.last().unwrap().score))
            {
                return Ok(());
            }
        } else {
            let item = group.items[self.main];
            echoes[0] = item;
            if !echoes[1..]
                .iter()
                .any(|e| e.instance_id == item.instance_id)
            {
                scorer.visit(weapon, echoes)?;
            }
            self.main += 1;
            if self.main < group.items.len() {
                return Ok(());
            }
        }
        self.advance(pool.len(), cost < limit);
        Ok(())
    }
}

/// Stop between steps to pause, resume with another step, or consume with
/// cancel to report only the candidates already seen.
pub struct FastSearch<'a> {
    run: Run<'a>,
    groups: Vec<Mains<'a>>,
    cursor: Cursor,
    truncated: bool,
    evaluations: u64,
}

impl<'a> FastSearch<'a> {
    /// None searches the whole bag. An explicit shortlist keeps required
    /// and worn items even when they exceed the requested number. Remaining
    /// places prefer level, rarity, then number of tuned rolls and lowest ID.
    /// Use a cap or bounded steps for large bags with few dominated copies.
    pub fn new(
        bundle: &'a GameDataBundle,
        snapshot: &'a SolverSnapshot,
        id: u32,
        request: &'a Search<'a>,
        shortlist: Option<usize>,
    ) -> Result<Self, ScoreError> {
        let mut run = Run::new(bundle, snapshot, id, request)?;
        let owner = EquipmentOwner::Equipped(id);
        let default = resonator_default(bundle, id).map_err(ScoreError::Unsupported)?;
        let monotone = run
            .pool
            .iter()
            .all(|e| e.substats.iter().all(|r| r.value >= 0.))
            && match &default.score {
                DefaultScore::StatWeights { weights } => weights.values().all(|&w| w >= 0.),
                DefaultScore::OwnDps {} => monotone_damage(bundle, id, request),
            };
        if monotone {
            prune(&mut run.pool, &owner, request);
        }
        let before = run.pool.len();
        if let Some(limit) = shortlist.filter(|&n| n < before) {
            let pinned =
                |e: &&SolverEcho| e.owner == owner || request.include.contains(&e.instance_id);
            let keep = limit.max(run.pool.iter().filter(|e| pinned(e)).count());
            run.pool.sort_by_key(|e| {
                std::cmp::Reverse((pinned(e), e.level, e.rarity, e.substats.len()))
            });
            run.pool.truncate(keep);
            run.pool.sort_by_key(|e| e.instance_id);
        }
        let truncated = run.pool.len() < before;
        let mut mains = run.pool.clone();
        mains.sort_by_key(|e| profile(e));
        let groups = mains
            .chunk_by(|a, b| profile(a) == profile(b))
            .map(|items| Mains {
                items: items.to_vec(),
                upper: (monotone && items.len() > 1).then(|| upper(items)),
            })
            .collect();
        Ok(Self {
            run,
            groups,
            cursor: Cursor::default(),
            truncated,
            evaluations: 0,
        })
    }

    fn tasks(&self) -> usize {
        self.run.weapons.len() * (self.groups.len() + 1)
    }

    /// Counts bounded work units including bound checks and rejected layouts.
    pub fn evaluations(&self) -> u64 {
        self.evaluations
    }

    /// Returns true once all shortlisted layouts have been visited.
    pub fn step(&mut self, budget: usize) -> Result<bool, ScoreError> {
        for _ in 0..budget {
            if self.cursor.task == self.tasks() {
                break;
            }
            self.cursor.tick(
                &mut self.run.scorer,
                &self.run.pool,
                &self.run.weapons,
                &self.groups,
            )?;
            self.evaluations += 1;
        }
        Ok(self.cursor.task == self.tasks())
    }

    pub fn cancel(self) -> Result<SearchResult, ScoreError> {
        let complete = !self.truncated && self.cursor.task == self.tasks();
        self.run.scorer.finish(complete)
    }

    pub fn finish(mut self) -> Result<SearchResult, ScoreError> {
        while !self.step(usize::MAX)? {}
        self.cancel()
    }
}

#[cfg(not(target_arch = "wasm32"))]
/// Search the same pool as FastSearch, partitioned by weapon and main profile.
pub fn parallel(
    bundle: &GameDataBundle,
    snapshot: &SolverSnapshot,
    id: u32,
    request: &Search<'_>,
    shortlist: Option<usize>,
) -> Result<SearchResult, ScoreError> {
    use rayon::prelude::*;
    let mut search = FastSearch::new(bundle, snapshot, id, request, shortlist)?;
    let tasks = search.tasks();
    let chunk = tasks.div_ceil(rayon::current_num_threads()).max(1);
    let results: Result<Vec<_>, ScoreError> = (0..tasks)
        .into_par_iter()
        .step_by(chunk)
        .map(|start| {
            let mut scorer = Run::new(bundle, snapshot, id, request)?.scorer;
            let mut cursor = Cursor {
                task: start,
                ..Default::default()
            };
            while cursor.task < (start + chunk).min(tasks) {
                cursor.tick(
                    &mut scorer,
                    &search.run.pool,
                    &search.run.weapons,
                    &search.groups,
                )?;
            }
            Ok(scorer.best)
        })
        .collect();
    for candidate in results?.into_iter().flatten() {
        candidate.retain(&mut search.run.scorer.best, request.top);
    }
    search.run.scorer.finish(!search.truncated)
}
