use super::*;

pub(super) struct Bounds {
    // At each suffix, relax cost and maximize each stat independently for 1..4 slots.
    suffix: Vec<[Values; 4]>,
    sets: Vec<(u16, Vec<u8>, Vec<usize>)>,
    pub(super) seed: Option<f32>,
}

impl Bounds {
    pub(super) fn new(run: &Run<'_>, monotone: bool) -> Self {
        let pool = &run.pool;
        let mut suffix: Vec<[Values; 4]> = Vec::new();
        let mut sets = Vec::new();
        if monotone {
            suffix.resize(pool.len() + 1, [[0.; KEYS.len()]; 4]);
            for i in (0..pool.len()).rev() {
                let v = values(pool[i]);
                for slots in 0..4 {
                    for (key, value) in v.iter().enumerate() {
                        let rest = if slots == 0 {
                            0.
                        } else {
                            suffix[i + 1][slots - 1][key]
                        };
                        suffix[i][slots][key] = suffix[i + 1][slots][key].max(rest + value);
                    }
                }
            }
            for set in &run.scorer.bundle.entities.sonatas {
                let indices: Vec<_> = pool
                    .iter()
                    .enumerate()
                    .rev()
                    .filter(|(_, e)| e.sonata_id == set.id)
                    .map(|(i, _)| i)
                    .take(5)
                    .collect();
                if set
                    .piece_thresholds
                    .iter()
                    .any(|&n| n as usize <= indices.len())
                {
                    sets.push((set.id, set.piece_thresholds.clone(), indices));
                }
            }
        }
        Self {
            suffix,
            sets,
            seed: None,
        }
    }

    pub(super) fn remaining(
        &self,
        echoes: &[&SolverEcho],
        start: usize,
        free: usize,
    ) -> Option<&Values> {
        if self.suffix.is_empty() || free == 0 {
            return None;
        }
        // Don't extrapolate a score across a set activation. Count duplicates
        // in the suffix as distinct to overestimate what could still activate.
        for (set, thresholds, last) in &self.sets {
            let have = echoes
                .iter()
                .enumerate()
                .filter(|(i, e)| {
                    e.sonata_id == *set
                        && !echoes[..*i]
                            .iter()
                            .any(|p| p.sonata_id == *set && p.echo_id == e.echo_id)
                })
                .count();
            let extra = last.iter().take_while(|&&i| i >= start).count().min(free);
            if thresholds
                .iter()
                .any(|&n| have < (n as usize) && n as usize <= have + extra)
            {
                return None;
            }
        }
        Some(&self.suffix[start][free - 1])
    }
}
