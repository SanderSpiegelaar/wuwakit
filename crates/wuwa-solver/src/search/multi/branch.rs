// Port of combineTeamLoadouts, Wuthering Tools (GPL-3.0), src/calculator/teamOptimizer.ts
// https://github.com/ryanbenson/wuthering-waves-optimizer/tree/af622fe26a340b91c930062759bd2e4b124762cb
// 2026-12-27: resumable DFS over whole squads, with actual gear buffs and weapon conflicts.
use super::*;

const SMALL: usize = 65_536;
// Each small product has at most three prefixes per leaf in either traversal.
const VISITS: usize = 3 * SMALL;
const LARGE_ROWS: usize = 2048;

#[derive(Clone, Copy, Default)]
pub(super) struct Cursor {
    depth: usize,
    indices: [usize; 3],
    visits: usize,
}

impl Cursor {
    fn advance(&mut self, length: impl Fn(usize) -> usize) -> bool {
        self.visits += 1;
        loop {
            self.indices[self.depth] += 1;
            if self.indices[self.depth] < length(self.depth) {
                return self.visits < VISITS;
            }
            self.indices[self.depth] = 0;
            if self.depth == 0 {
                return false;
            }
            self.depth -= 1;
        }
    }
}

pub(super) struct Row {
    picks: [usize; 3],
    dps: f64,
}

impl MultiSearch<'_> {
    pub(super) fn next_order(&mut self, start: usize) {
        let small = self
            .members
            .iter()
            .fold(1usize, |p, m| p.saturating_mul(m.list.len()))
            <= SMALL;
        self.phase = if !small && start + 1 < self.members.len() {
            Phase::Greedy {
                start: start + 1,
                depth: 0,
            }
        } else {
            Phase::Rows {
                team: 0,
                cursor: Cursor::default(),
                limit: if small { usize::MAX } else { LARGE_ROWS },
            }
        };
    }

    fn conflicts(&self, mut prior: std::ops::Range<usize>, index: usize) -> bool {
        let loadout = &self.members[index].list[self.picks[index]].loadout;
        prior.any(|j| {
            items(&self.members[j].list[self.picks[j]].loadout)
                .any(|id| items(loadout).any(|other| other == id))
        })
    }

    fn score_row(&mut self, team: usize) -> Result<f64, ScoreError> {
        let team = &mut self.teams[team];
        self.builds.clear();
        let mut picks = [0; 3];
        for (i, pick) in picks.iter_mut().enumerate().take(team.ids.len()) {
            let member = team.offset + i;
            *pick = self.picks[member];
            self.builds
                .push(self.members[member].list[*pick].build.clone());
        }
        let dps = team.plan.score(&self.builds)?;
        team.rows.push(Row { picks, dps });
        Ok(dps)
    }

    // Keep greedy rows too, even when a large squad hits its scoring budget.
    pub(super) fn consider(&mut self) -> Result<(), ScoreError> {
        let mut dps = [0.; 3];
        for (i, value) in dps.iter_mut().enumerate().take(self.teams.len()) {
            *value = self.score_row(i)?;
        }
        self.record(dps)
    }

    pub(super) fn row(
        &mut self,
        team: usize,
        mut cursor: Cursor,
        limit: usize,
    ) -> Result<(), ScoreError> {
        let offset = self.teams[team].offset;
        let n = self.teams[team].ids.len();
        let index = offset + cursor.depth;
        self.picks[index] = cursor.indices[cursor.depth];
        if !self.conflicts(offset..index, index) {
            if cursor.depth + 1 < n {
                cursor.depth += 1;
                self.phase = Phase::Rows {
                    team,
                    cursor,
                    limit,
                };
                return Ok(());
            }
            self.score_row(team)?;
        }
        let rows = &mut self.teams[team].rows;
        self.phase =
            if rows.len() < limit && cursor.advance(|i| self.members[offset + i].list.len()) {
                Phase::Rows {
                    team,
                    cursor,
                    limit,
                }
            } else if rows.is_empty() {
                Phase::Done
            } else {
                rows.sort_unstable_by(|a, b| b.dps.total_cmp(&a.dps).then(a.picks.cmp(&b.picks)));
                rows.dedup_by_key(|r| r.picks);
                if team + 1 < self.teams.len() {
                    Phase::Rows {
                        team: team + 1,
                        cursor: Cursor::default(),
                        limit,
                    }
                } else {
                    Phase::Joint(Cursor::default())
                }
            };
        Ok(())
    }

    fn total(&self, dps: &[f64; 3]) -> f64 {
        self.teams
            .iter()
            .zip(dps)
            .map(|(team, value)| team.weight * value)
            .sum()
    }

    pub(super) fn joint(&mut self, mut cursor: Cursor) -> Result<(), ScoreError> {
        // Unchosen indices are zero. Each best whole row maximizes over actual
        // teammate gear, relaxing only conflicts between squads. Preserve ties for supports.
        let mut dps = [0.; 3];
        for (i, team) in self.teams.iter().enumerate() {
            dps[i] = team.rows[cursor.indices[i]].dps;
        }
        let team = &self.teams[cursor.depth];
        let prune = self
            .best
            .as_ref()
            .is_some_and(|best| self.total(&dps) < best.total);
        if prune {
            cursor.indices[cursor.depth] = team.rows.len();
        } else {
            let row = &team.rows[cursor.indices[cursor.depth]];
            let range = team.offset..team.offset + team.ids.len();
            self.picks[range.clone()].copy_from_slice(&row.picks[..team.ids.len()]);
            if !range.into_iter().any(|i| self.conflicts(0..team.offset, i)) {
                if cursor.depth + 1 < self.teams.len() {
                    cursor.depth += 1;
                    self.phase = Phase::Joint(cursor);
                    return Ok(());
                }
                self.record(dps)?;
            }
        }
        self.phase = if cursor.advance(|i| self.teams[i].rows.len()) {
            Phase::Joint(cursor)
        } else {
            Phase::Done
        };
        Ok(())
    }

    fn record(&mut self, dps: [f64; 3]) -> Result<(), ScoreError> {
        let total = self.total(&dps);
        let support = self
            .members
            .iter()
            .zip(self.picks)
            .filter(|(m, _)| m.support)
            .map(|(m, i)| m.list[i].score)
            .sum::<f64>();
        if !total.is_finite() || !support.is_finite() {
            return Err(invalid("squads.score", ValidationCode::InvalidField));
        }
        if self
            .best
            .as_ref()
            .is_none_or(|old| (total, support) > (old.total, old.support))
        {
            self.best = Some(Assignment {
                total,
                support,
                dps,
                picks: self.picks,
            });
        }
        Ok(())
    }
}
