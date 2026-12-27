#[path = "kits/augusta.rs"]
mod augusta;
#[path = "data/augusta.rs"]
mod data;
#[path = "kits/mortefi.rs"]
mod mortefi;
#[path = "kits/verina.rs"]
mod verina;

use data::roll;
use wuwakit_formulas::effects::*;
use wuwakit_schema::{
    GameDataBundle, SolverForte, SolverSnapshot,
    StatKey::*,
    bundle::{combat_constants::Enemy, effects::ActiveBuff, entities::Element, scenarios::*},
};

fn fixture(id: u32) -> (GameDataBundle, SolverSnapshot) {
    let (mut b, mut s) = data::fixture();
    (b.entities, b.echo_tables.main_stats) =
        serde_json::from_str(include_str!("kits/patch.json")).unwrap();
    let r = &mut s.resonators[0];
    r.resonator_id = id;
    r.inherent_skills = [true; 2];
    r.minor_nodes = [true; 8];
    r.forte = SolverForte {
        normal: 10,
        skill: 10,
        circuit: 10,
        liberation: 10,
        intro: 10,
    };
    let (weapon, rank, slots, set) = match id {
        1306 => (21_010_046, 1, [0, 3, 4, 5, 6], 20),
        1204 => (21_030_084, 2, [1, 7, 8, 9, 10], 13),
        1503 => (21_050_024, 5, [2, 11, 12, 13, 14], 7),
        _ => unreachable!(),
    };
    s.weapons[0].weapon_id = weapon;
    s.weapons[0].rank = rank;
    for (item, index) in s.echoes.iter_mut().zip(slots) {
        let e = &b.entities.echoes[index];
        item.echo_id = e.id;
        item.sonata_id = if matches!(index, 3 | 4) { 3 } else { set };
        assert!(e.sonata_ids.contains(&item.sonata_id));
        assert_eq!(e.cost, item.cost);
        item.substats.clear();
        if id != 1306 && e.cost == 3 {
            item.main_stat = roll(EnergyRegen, 32.);
        }
    }
    (b, s)
}
fn build<'a>(b: &'a GameDataBundle, s: &'a SolverSnapshot) -> Build<'a> {
    Build::new(
        b,
        &s.resonators[0],
        &s.weapons[0],
        &s.echoes.iter().collect::<Vec<_>>(),
    )
    .unwrap()
}
fn entry(dealer: u32, hit_id: u64, provider: u32, buffs: &[(&str, u16)]) -> ScenarioHit {
    ScenarioHit {
        resonator_id: dealer,
        hit: HitReference::Resonator { hit_id },
        count: 1,
        active_buffs: buffs
            .iter()
            .map(|&(id, stacks)| ActiveBuff {
                effect_id: id.into(),
                provider_resonator_id: provider,
                provider_weapon_rank: None,
                without_inherent_skill: None,
                stacks,
            })
            .collect(),
    }
}
fn resolve<'a>(
    b: &'a GameDataBundle,
    s: &'a SolverSnapshot,
    row: u64,
    buffs: &[(&str, u16)],
    report: impl FnMut(Event<'a, '_>),
) -> ResolvedHit<'a> {
    let id = s.resonators[0].resonator_id;
    EffectPlan::new(b, &[id], &entry(id, row, id, buffs))
        .unwrap()
        .resolve(&[build(b, s)], report)
        .unwrap()
}
fn enemy() -> Enemy {
    Enemy {
        id: "training".into(),
        level: 90,
        class: None,
        resistances_pct: [Element::Electro, Element::Fusion, Element::Spectro]
            .map(|x| (x, 10.))
            .into(),
        enemy_base_def: None,
    }
}
fn close(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-9, "{a} != {b}");
}

#[test]
fn support_requires_a_default_even_for_a_known_kit() {
    let (mut b, _) = fixture(1306);
    b.resonator_defaults[0].resonator_id = 1306;
    assert_eq!(resonator_default(&b, 1306).unwrap().resonator_id, 1306);
    assert_eq!(resonator_default(&b, 1204), Err(UnsupportedResonator(1204)));
}

#[test]
fn incoming_outros_only_deepen_matching_teammate_hits() {
    for (provider, dealer, row, buff, amount) in [
        (1306, 1204, 1204020010, "augusta-outro", 0.15),
        (1204, 1306, 1306210101, "mortefi-outro", 0.38),
        (1204, 1306, 1306001001, "mortefi-outro", 0.),
    ] {
        let (b, s) = fixture(provider);
        let (_, target) = fixture(dealer);
        let hit = EffectPlan::new(
            &b,
            &[provider, dealer],
            &entry(dealer, row, provider, &[(buff, 1)]),
        )
        .unwrap()
        .resolve(&[build(&b, &s), build(&b, &target)], |_| {})
        .unwrap();
        close(hit.deepen, amount);
    }
}

#[test]
fn unsupported_effects_are_reported_at_unlock() {
    for (id, row, checklist) in [
        (
            1306,
            1306001001,
            &[
                (0, "augusta-glory"),
                (0, "augusta-valor"),
                (0, "augusta-majesty"),
                (0, "augusta-realm"),
                (1, "augusta-poise"),
                (5, "augusta-shield"),
            ][..],
        ),
        (
            1204,
            1204006020,
            &[
                (0, "mortefi-annoyance"),
                (2, "mortefi-energy"),
                (4, "mortefi-extension"),
            ],
        ),
        (
            1503,
            1503608014,
            &[
                (0, "verina-blossom-heal"),
                (0, "verina-grace"),
                (0, "verina-photosynthesis"),
                (0, "verina-mark-healing"),
                (1, "verina-continuous"),
                (2, "verina-energy"),
                (3, "verina-mark-heal"),
                (6, "verina-harvest-heal"),
            ],
        ),
    ] {
        let (b, mut s) = fixture(id);
        for node in 0..=6 {
            s.resonators[0].resonance_chain = node;
            let mut unsupported = vec![];
            resolve(&b, &s, row, &[], |e| {
                if let Event::Skipped {
                    effect,
                    reason: Skip::Unsupported,
                    ..
                } = e
                {
                    unsupported.push(effect.id.as_str());
                }
            });
            for &(unlock, name) in checklist {
                assert_eq!(
                    unsupported.contains(&name),
                    node >= unlock,
                    "{name} S{node}"
                );
            }
        }
    }
}

#[test]
fn damage_uses_the_row_element_and_rejects_healing() {
    use wuwakit_formulas::HitError;
    use wuwakit_schema::bundle::entities::HitKind;
    for id in [1306, 1204, 1503] {
        let (b, s) = fixture(id);
        let kit = b.entities.resonators.iter().find(|r| r.id == id).unwrap();
        for row in &kit.hits {
            let h = resolve(&b, &s, row.id, &[], |_| {});
            let mut target = enemy();
            if let HitKind::Damage { element, .. } = row.kind {
                assert!(h.damage(&target).unwrap().expected >= 0.);
                target.resistances_pct.remove(&element);
                assert_eq!(h.damage(&target), Err(HitError::MissingResistance));
            } else {
                assert_eq!(h.damage(&target), Err(HitError::NotDamage));
            }
        }
    }
}

#[path = "kits/scoring.rs"]
mod scoring;
