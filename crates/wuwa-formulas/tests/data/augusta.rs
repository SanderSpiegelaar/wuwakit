use wuwakit_schema::{
    EquipmentOwner, GameDataBundle, SolverEcho, SolverForte, SolverResonator, SolverSnapshot,
    SolverWeapon,
    StatKey::{self, *},
    StatRoll,
    bundle::{
        echo_tables::MainStats,
        entities::{Phantom, ResonatorLevel, WeaponLevel, WeaponType},
    },
    parse_bundle,
};

pub fn roll(key: StatKey, value: f64) -> StatRoll {
    StatRoll { key, value }
}

pub fn fixture() -> (GameDataBundle, SolverSnapshot) {
    let mut b = parse_bundle(include_str!("../../../../tests/golden/bundle/valid.json")).unwrap();
    // Patch 4.0 level rows from the resonator and weapon ingest tests.
    let r = &mut b.entities.resonators[0];
    r.id = 1306;
    r.weapon_type = WeaponType::Broadblade;
    r.levels = vec![ResonatorLevel {
        level: 90,
        ascension: 6,
        base_hp_points: 10300.,
        base_atk_points: 462.5,
        base_def_points: 1112.2202,
        crit_rate_pct: 5.,
        crit_dmg_pct: 150.,
        energy_regen_pct: 100.,
    }];
    r.minor_nodes = [
        roll(CritRate, 1.2),
        roll(CritRate, 2.8),
        roll(AtkPct, 1.8),
        roll(AtkPct, 4.2),
        roll(AtkPct, 1.8),
        roll(AtkPct, 4.2),
        roll(CritRate, 1.2),
        roll(CritRate, 2.8),
    ];
    let w = &mut b.entities.weapons[0];
    w.id = 21_010_046;
    w.weapon_type = WeaponType::Broadblade;
    w.levels = vec![WeaponLevel {
        level: 90,
        ascension: 6,
        base_atk_points: 675.,
        secondary_stat: roll(CritRate, 12.15),
    }];
    let sonata = b.entities.sonatas[0].clone();
    b.entities.sonatas = [1, 2, 3, 5]
        .map(|n| {
            let mut s = sonata.clone();
            s.id = n.into();
            s.piece_thresholds = vec![n];
            s
        })
        .into();
    let template = b.entities.echoes[0].clone();
    b.entities.echoes.clear();
    b.echo_tables.main_stats.clear();
    let mut echoes = Vec::new();
    for (id, cost, main, fixed, substats) in [
        (
            1,
            4,
            roll(CritDmg, 44.),
            roll(AtkFlat, 150.),
            vec![roll(AtkFlat, 40.)],
        ),
        (
            2,
            3,
            roll(ElectroDmg, 30.),
            roll(AtkFlat, 100.),
            vec![roll(CritRate, 8.1)],
        ),
        (
            3,
            3,
            roll(ElectroDmg, 30.),
            roll(AtkFlat, 100.),
            vec![roll(EnergyRegen, 10.)],
        ),
        (
            4,
            1,
            roll(AtkPct, 18.),
            roll(HpFlat, 2280.),
            vec![roll(DefPct, 10.), roll(DefFlat, 50.)],
        ),
        (
            5,
            1,
            roll(AtkPct, 18.),
            roll(HpFlat, 2280.),
            vec![roll(HpPct, 9.), roll(CritDmg, 15.)],
        ),
    ] {
        let mut e = template.clone();
        e.id = id;
        e.cost = cost;
        e.sonata_ids = vec![1, 2, 3, 5];
        if id == 2 {
            e.phantoms.push(Phantom {
                names: Default::default(),
                asset_keys: vec!["phantom.webp".into()],
            });
        }
        b.entities.echoes.push(e);
        if !b.echo_tables.main_stats.iter().any(|row| row.cost == cost) {
            b.echo_tables.main_stats.push(MainStats {
                cost,
                rarity_stars: 5,
                level: 25,
                variable: vec![main],
                fixed,
            });
        }
        echoes.push(SolverEcho {
            fingerprint: String::new(),
            instance_id: format!("00000000-0000-4000-8000-{id:012}").parse().unwrap(),
            echo_id: id,
            sonata_id: 5,
            cost,
            rarity: 5,
            level: 25,
            main_stat: main,
            second_main_stat: fixed,
            substats,
            owner: EquipmentOwner::Unequipped,
            slot: None,
        });
    }
    (
        b,
        SolverSnapshot {
            resonators: vec![SolverResonator {
                resonator_id: 1306,
                level: 90,
                ascension: 6,
                resonance_chain: 0,
                forte: SolverForte {
                    normal: 1,
                    skill: 1,
                    circuit: 1,
                    liberation: 1,
                    intro: 1,
                },
                inherent_skills: [false; 2],
                minor_nodes: [true, true, true, true, false, false, false, false],
            }],
            weapons: vec![SolverWeapon {
                instance_id: "00000000-0000-4000-8000-000000000006".parse().unwrap(),
                weapon_id: 21_010_046,
                level: 90,
                ascension: 6,
                rank: 1,
                owner: EquipmentOwner::Equipped(1204),
            }],
            echoes,
            unlocks: vec![],
            unknown_fields: vec![],
        },
    )
}
