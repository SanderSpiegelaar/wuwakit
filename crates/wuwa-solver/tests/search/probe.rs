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

#[test]
#[ignore = "set WUWA_PROBE_BUNDLE to local 4.0.8-1 game-data.json and run in release"]
fn bag_probe() {
    let b = bundle();
    let req = Search::default();
    for size in [500, 3000] {
        let s = bag(&b, size, 10);
        for threaded in [false, true] {
            let start = Instant::now();
            let result = if threaded {
                parallel(&b, &s, AUGUSTA, &req, Some(16)).unwrap()
            } else {
                FastSearch::new(&b, &s, AUGUSTA, &req, Some(16))
                    .unwrap()
                    .finish()
                    .unwrap()
            };
            eprintln!(
                "{size} parallel={threaded} wall={:?} full={} score={:?}",
                start.elapsed(),
                result.full_search,
                result.builds.first().map(|b| b.score)
            );
        }
    }
}
