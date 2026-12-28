use super::*;
use std::collections::VecDeque;

#[derive(PartialEq)]
struct Key {
    id: u32,
    weapon: Uuid,
    slots: [Uuid; 5],
    score: f32,
    best: Option<Loadout>,
}

struct Entry {
    key: Key,
    all: Vec<Uuid>,
    pairs: Vec<Uuid>,
    winners: [Option<usize>; 7],
}

#[derive(Default)]
pub(in crate::search::fast) struct Swaps(VecDeque<Entry>);

pub(super) struct Replay {
    key: Key,
    trials: Option<Vec<usize>>,
}

impl Replay {
    pub(super) fn advance(&mut self, start: &mut Start<'_>, all: usize, pairs: usize) {
        if let Some(trials) = &mut self.trials {
            start.trial = trials.pop().unwrap_or(5 * all + 10 * pairs * pairs);
        }
    }
}

impl Entry {
    // All seven choices are independent maxima over the same ordered trials.
    // Removing losers cannot change a maximum. Keep the original order for
    // ties, and try every newly eligible single (including after dominance
    // pruning). A missing winner or changed pair list needs a fresh pass.
    fn trials(&self, all: &[&SolverEcho], pairs: &[&SolverEcho]) -> Option<Vec<usize>> {
        if !self
            .pairs
            .iter()
            .copied()
            .eq(pairs.iter().map(|e| e.instance_id))
        {
            return None;
        }
        let mut trials = Vec::new();
        for i in self.winners.into_iter().flatten() {
            if i < self.all.len() * 5 {
                let j = all
                    .binary_search_by_key(&self.all[i / 5], |e| e.instance_id)
                    .ok()?;
                trials.push(j * 5 + i % 5);
            } else {
                trials.push(i - self.all.len() * 5 + all.len() * 5);
            }
        }
        let mut old = self.all.iter().copied().peekable();
        for (j, e) in all.iter().enumerate() {
            while old.next_if(|&id| id < e.instance_id).is_some() {}
            if old.peek() != Some(&e.instance_id) {
                trials.extend(j * 5..j * 5 + 5);
            }
        }
        trials.sort_unstable_by(|a, b| b.cmp(a));
        trials.dedup();
        Some(trials)
    }
}

impl Swaps {
    pub(super) fn prepare(
        &self,
        start: &Start<'_>,
        scorer: &Scorer<'_>,
        all: &[&SolverEcho],
        pairs: &[&SolverEcho],
    ) -> Replay {
        let key = Key {
            id: scorer.state.resonator_id,
            weapon: start.weapon.instance_id,
            slots: start.slots.map(|e| e.instance_id),
            score: start.score,
            best: scorer.best.first().map(|b| b.loadout.clone()),
        };
        let trials = self
            .0
            .iter()
            .rev()
            .find(|e| e.key == key)
            .and_then(|e| e.trials(all, pairs));
        Replay { key, trials }
    }

    pub(super) fn record(
        &mut self,
        replay: Replay,
        start: &Start<'_>,
        all: &[&SolverEcho],
        pairs: &[&SolverEcho],
    ) {
        if replay.trials.is_some() {
            return;
        }
        if self.0.len() == 64 {
            self.0.pop_front();
        }
        self.0.push_back(Entry {
            key: replay.key,
            all: all.iter().map(|e| e.instance_id).collect(),
            pairs: pairs.iter().map(|e| e.instance_id).collect(),
            winners: start.winners,
        });
    }
}
