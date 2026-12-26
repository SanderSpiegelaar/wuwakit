use super::*;
use std::time::Instant;

fn bundle() -> GameDataBundle {
    let path = std::env::var("WUWA_PROBE_BUNDLE").unwrap();
    wuwakit_schema::parse_bundle(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn bag(b: &GameDataBundle, size: usize, mut seed: u64) -> SolverSnapshot {
    let (_, mut s) = fixture();
    let mut draw = |n: usize| {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
        (seed >> 32) as usize % n
    };
    let mut stats: Vec<_> = b
        .echo_tables
        .substats
        .iter()
        .filter(|r| r.rarity_stars == 5)
        .collect();
    s.echoes = (0..size)
        .map(|i| {
            let item = &b.entities.echoes[draw(b.entities.echoes.len())];
            let level = if i % 6 == 0 { 25 } else { draw(25) as u8 };
            let row = b
                .echo_tables
                .main_stats
                .iter()
                .find(|r| r.rarity_stars == 5 && r.cost == item.cost && r.level == level)
                .unwrap();
            let uuid = std::array::from_fn(|_| draw(256) as u8);
            let mut substats = Vec::new();
            for j in 0..usize::from(level / 5) {
                let k = j + draw(stats.len() - j);
                stats.swap(j, k);
                let stat = stats[j];
                substats.push(data::roll(stat.key, stat.values[draw(stat.values.len())]));
            }
            substats.sort_by_key(|r| r.key as u8);
            SolverEcho {
                instance_id: Uuid::from_bytes(uuid),
                echo_id: item.id,
                sonata_id: item.sonata_ids[draw(item.sonata_ids.len())],
                cost: item.cost,
                rarity: 5,
                level,
                main_stat: row.variable[draw(row.variable.len())],
                second_main_stat: row.fixed,
                substats,
                owner: EquipmentOwner::Unequipped,
                fingerprint: String::new(),
                slot: None,
            }
        })
        .collect();
    s
}

const LIMIT: usize = 24;

// macOS ps reports accumulated process CPU time across all Rayon workers.
fn cpu_seconds() -> f64 {
    let output = std::process::Command::new("ps")
        .args(["-o", "time=", "-p", &std::process::id().to_string()])
        .output()
        .unwrap();
    assert!(output.status.success());
    std::str::from_utf8(&output.stdout)
        .unwrap()
        .trim()
        .split(':')
        .fold(0., |t, v| 60. * t + v.parse::<f64>().unwrap())
}

#[test]
#[ignore = "set WUWA_PROBE_BUNDLE to local 4.0.8-1 game-data.json and run in release"]
fn bag_probe() {
    let b = bundle();
    let req = Search::default();
    for size in [500, 3000] {
        let s = bag(&b, size, 10);
        let mut previous = None;
        for threaded in [false, true] {
            let cpu = cpu_seconds();
            let start = Instant::now();
            let result = if threaded {
                parallel(&b, &s, AUGUSTA, &req, Some(LIMIT)).unwrap()
            } else {
                FastSearch::new(&b, &s, AUGUSTA, &req, Some(LIMIT))
                    .unwrap()
                    .finish()
                    .unwrap()
            };
            let wall = start.elapsed();
            let elapsed_cpu = cpu_seconds() - cpu;
            eprintln!(
                "{size} parallel={threaded} wall={wall:?} CPU={elapsed_cpu:.2}s full={} score={:?}",
                result.full_search,
                result.builds.first().map(|b| b.score)
            );
            assert!(!result.full_search && !result.builds.is_empty());
            if let Some(first) = previous {
                assert_eq!(first, result);
            }
            previous = Some(result);
        }
    }
}

#[test]
#[ignore = "release probe with WUWA_PROBE_BUNDLE"]
fn shortlist_quality() {
    let b = bundle();
    let req = Search::default();
    let mut feasible = 0;
    let mut worst = 0_f64;
    let mut sum = 0.;
    let mut misses = 0;
    for seed in 1..=1000 {
        let s = bag(&b, 30, seed);
        let exact = parallel(&b, &s, AUGUSTA, &req, None).unwrap();
        assert!(exact.full_search);
        let Some(best) = exact.builds.first() else {
            continue;
        };
        let result = parallel(&b, &s, AUGUSTA, &req, Some(LIMIT)).unwrap();
        assert!(!result.full_search);
        let gap = 100. * (1. - result.builds.first().map_or(0., |r| r.score) / best.score);
        if gap > 0.5 {
            misses += 1;
            eprintln!("seed {seed} gap {gap}%");
        }
        worst = worst.max(gap);
        sum += gap;
        feasible += 1;
        if feasible == 50 {
            eprintln!(
                "{feasible} feasible of {seed}, mean loss {}%, worst {worst}%, missed {misses}",
                sum / 50.
            );
            break;
        }
    }
    assert_eq!(feasible, 50);
    assert_eq!(misses, 0);
}
