use super::*;
use std::time::Instant;

pub(super) fn bundle() -> GameDataBundle {
    let path = std::env::var("WUWA_PROBE_BUNDLE").unwrap();
    wuwakit_schema::parse_bundle(&std::fs::read_to_string(path).unwrap()).unwrap()
}

pub(super) fn bag(b: &GameDataBundle, size: usize, mut seed: u64) -> SolverSnapshot {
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

// Measured with the 19c1cbe selector, parallel(..., Some(96)), same bag generator.
// Keep the baseline fixed so later changes to the selector cannot move it.
const CAP96: [f64; 45] = [
    5803.631512124903,
    5235.737075577095,
    6127.082492500235,
    5740.951819386587,
    6040.830190383123,
    5553.377720111647,
    5799.676708001207,
    5788.66284703529,
    5975.627327942597,
    4845.596351748671,
    5741.75089381238,
    6984.70453136383,
    7045.908294084407,
    6047.887529120298,
    8329.862986402652,
    // Hold-out, 500 then 3000 Echoes.
    4805.762556141562,
    5898.960786830139,
    6888.865002959879,
    6412.2475869331465,
    5471.558327538199,
    5830.315564672607,
    5409.873422469503,
    5302.707358729074,
    5560.101829403252,
    5967.708298813366,
    5768.532653360949,
    5768.671432780497,
    5555.1915139505,
    6089.87290183967,
    6260.720912258879,
    5326.835738031057,
    6412.198609927629,
    5302.673137260567,
    5306.881185141678,
    5910.764607119088,
    6534.451766007372,
    6835.493706773928,
    6633.007750879428,
    7294.579766621147,
    6072.687221415783,
    7009.463311760973,
    6314.72766995349,
    6901.511538697507,
    6505.932855821954,
    7726.760032277505,
];

fn random_starts(b: &GameDataBundle, s: &SolverSnapshot, mut seed: u64) -> f64 {
    let d = b
        .resonator_defaults
        .iter()
        .find(|r| r.resonator_id == AUGUSTA)
        .unwrap();
    let plan = ScenarioPlan::new(b, AUGUSTA, &d.scenario_id, None).unwrap();
    let mut draw = |n: usize| {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
        (seed >> 32) as usize % n
    };
    let mut best = 0_f64;
    let score = |items: [&SolverEcho; 5]| {
        let build = Build::new(b, &s.resonators[0], &s.weapons[0], &items).unwrap();
        let stats = build.final_stats().unwrap().stats;
        let deficit = (d.energy_regen_floor_pct / 100. - stats[EnergyRegen] - 1e-9).max(0.)
            + (d.crit_rate_floor_pct / 100. - stats[CritRate] - 1e-9).max(0.);
        if deficit > 0. {
            -deficit
        } else {
            plan.score(&[build]).unwrap()
        }
    };
    for _ in 0..200 {
        let mut slots = [&s.echoes[0]; 5];
        let mut cost = 0;
        for i in 0..5 {
            loop {
                let item = &s.echoes[draw(s.echoes.len())];
                if !slots[..i].contains(&item) && cost + item.cost + 4 - i as u8 <= 12 {
                    slots[i] = item;
                    cost += item.cost;
                    break;
                }
            }
        }
        let mut current = score(slots);
        for sweep in 0..6 {
            for i in 0..5 {
                for _ in 0..48 {
                    let mut trial = slots;
                    trial[i] = &s.echoes[draw(s.echoes.len())];
                    if sweep % 2 == 1 {
                        trial[(i + 1 + draw(4)) % 5] = &s.echoes[draw(s.echoes.len())];
                    }
                    if trial.iter().map(|e| e.cost).sum::<u8>() > 12
                        || trial
                            .iter()
                            .enumerate()
                            .any(|(i, e)| trial[..i].contains(e))
                    {
                        continue;
                    }
                    trial[1..].sort_unstable_by_key(|e| e.instance_id);
                    let value = score(trial);
                    if value > current {
                        slots = trial;
                        current = value;
                    }
                }
            }
        }
        best = best.max(current);
    }
    best
}

#[test]
#[ignore = "WUWA_PROBE_BUNDLE plus CASE=0..44 for one release run"]
fn full_quality() {
    let i: usize = std::env::var("CASE").unwrap().parse().unwrap();
    let (size, seed) = match i {
        0..=9 => (500, 10 + i),
        10..=14 => (3000, i),
        15..=34 => (500, 30 + i - 15),
        35..=44 => (3000, 30 + i - 35),
        _ => panic!("CASE must be 0..44"),
    };
    let seed = seed as u64;
    let b = bundle();
    let s = bag(&b, size, seed);
    let req = Search::default();
    let reference = CAP96[i].max(random_starts(&b, &s, seed));
    let start = Instant::now();
    let single = FastSearch::new(&b, &s, AUGUSTA, &req, Some(LIMIT))
        .unwrap()
        .finish()
        .unwrap();
    let serial = start.elapsed().as_secs_f64();
    let start = Instant::now();
    let native = parallel(&b, &s, AUGUSTA, &req, Some(LIMIT)).unwrap();
    let threaded = start.elapsed().as_secs_f64();
    assert_eq!(native, single);
    assert!(!native.full_search);
    let score = native.builds.first().map_or(0., |b| b.score);
    let gap = (1. - score / reference) * 100.;
    eprintln!("RESULT {size} {seed} {score:.2} {reference:.2} {gap:.3}% {threaded:.3} {serial:.3}");
    assert!(gap <= 0.5 && (size < 3000 || (threaded < 5. && serial < 30.)));
}

#[test]
#[ignore = "release probe with WUWA_PROBE_BUNDLE"]
fn required_items_and_rankings() {
    let b = bundle();
    let run = |s: &SolverSnapshot, id, req: &Search, limit| {
        let start = Instant::now();
        let result = parallel(&b, s, id, req, Some(limit)).unwrap();
        (result, start.elapsed().as_secs_f64())
    };
    // One required Echo. The reference searches a wider shortlist.
    let (mut found, mut misses, mut worst, mut slowest) = (0, 0, 0_f64, 0_f64);
    for seed in 10..12 {
        let s = bag(&b, 500, seed);
        for i in (0..60).step_by(6) {
            let include = [s.echoes[i].instance_id];
            let req = Search {
                include: &include,
                ..Default::default()
            };
            let (result, time) = run(&s, AUGUSTA, &req, LIMIT);
            let (wide, _) = run(&s, AUGUSTA, &req, 40);
            slowest = slowest.max(time);
            match (result.builds.first(), wide.builds.first()) {
                (Some(a), Some(w)) => {
                    found += 1;
                    worst = worst.max(100. * (1. - a.score / w.score));
                }
                (None, Some(_)) => misses += 1,
                (Some(_), None) => found += 1,
                (None, None) => eprintln!("seed {seed} Echo {i}: none in either"),
            }
        }
    }
    eprintln!("required: found {found} missed {misses} worst {worst:.2}% slowest {slowest:.2}s");
    assert!(misses == 0 && worst <= 0.5);
    for seed in 10..13 {
        let s = bag(&b, 500, seed);
        let lists = [1, 5, 64].map(|top| {
            let req = Search {
                top,
                ..Default::default()
            };
            run(&s, AUGUSTA, &req, LIMIT)
        });
        assert!(!lists[0].0.builds.is_empty());
        for i in 1..lists.len() {
            let longer = &lists[i].0.builds;
            for build in &lists[i - 1].0.builds {
                assert!(longer.iter().any(|other| other.loadout == build.loadout));
            }
        }
        let mean = |i: usize| {
            let builds: &Vec<_> = &lists[i].0.builds;
            builds.iter().map(|b| b.score).sum::<f64>() / builds.len() as f64
        };
        eprintln!(
            "seed {seed}: top1 {:.1} top5 mean {:.1} last {:.1}, top64 mean {:.1} last {:.1}, {:.2}s",
            mean(0),
            mean(1),
            lists[1].0.builds.last().unwrap().score,
            mean(2),
            lists[2].0.builds.last().unwrap().score,
            lists[2].1
        );
    }
}

#[test]
#[ignore = "release probe with WUWA_PROBE_BUNDLE"]
fn verina_quality() {
    let b = bundle();
    let kit = b.entities.resonators.iter().find(|r| r.id == 1503).unwrap();
    // Five pieces of one Sonata and a high Energy Regen floor.
    for seed in 10..20 {
        let mut s = bag(&b, 3000, seed);
        s.resonators[0].resonator_id = kit.id;
        // Variation: 77% Energy Regen at level 90.
        s.weapons[0].weapon_id = 21_050_036;
        s.weapons[0].level = 90;
        s.weapons[0].ascension = 6;
        s.weapons[0].owner = EquipmentOwner::Unequipped;
        let req = Search::default();
        let start = Instant::now();
        let score = |limit| {
            let result = parallel(&b, &s, kit.id, &req, Some(limit)).unwrap();
            result.builds.first().map(|b| b.score)
        };
        let narrow = score(LIMIT);
        let time = start.elapsed().as_secs_f64();
        let wide = score(48);
        eprintln!("seed {seed}: {narrow:.2?} wide {wide:.2?} {time:.2}s");
        assert!(narrow.unwrap() >= 0.995 * wide.unwrap());
    }
}

#[test]
#[ignore = "release probe with WUWA_PROBE_BUNDLE"]
fn several_required_items() {
    let b = bundle();
    // Fifth Echoes that complete four required ones are rare in a large bag.
    let s = bag(&b, 3000, 23);
    let four = [72, 192, 12, 24].map(|i| s.echoes[i].instance_id);
    for n in [4, 3, 2] {
        let req = Search {
            include: &four[..n],
            ..Default::default()
        };
        let start = Instant::now();
        let native = parallel(&b, &s, AUGUSTA, &req, Some(LIMIT)).unwrap();
        let threaded = start.elapsed().as_secs_f64();
        let start = Instant::now();
        let single = FastSearch::new(&b, &s, AUGUSTA, &req, Some(LIMIT))
            .unwrap()
            .finish()
            .unwrap();
        let serial = start.elapsed().as_secs_f64();
        assert_eq!(native, single);
        let score = native.builds.first().map(|b| b.score);
        eprintln!("{n} required: {score:.2?} {threaded:.2}s, one thread {serial:.2}s");
        assert!(score >= Some(3294.8));
    }
}

mod tuning_value;
