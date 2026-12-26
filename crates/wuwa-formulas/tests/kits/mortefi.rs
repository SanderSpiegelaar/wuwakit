use super::*;

#[test]
fn marcato_triggers_and_reductions_by_sequence() {
    let (b, mut s) = fixture(1204);
    for node in 0..=6 {
        s.resonators[0].resonance_chain = node;
        let mut counts = vec![];
        let h = resolve(
            &b,
            &s,
            1204006020,
            &[
                ("mortefi-harmonic", 1),
                ("mortefi-vibrato", 50),
                ("mortefi-rhapsody", 2),
                ("mortefi-skill-marcato", 1),
                ("mortefi-marcato-crit", 1),
                ("mortefi-extension-marcato", 1),
                ("mortefi-quartet", 1),
                ("mortefi-finale", 1),
                ("weapon-21030084-atk_pct", 1),
                ("sonata-135-atk_pct", 1),
            ],
            |e| {
                if let Event::Extra(x) = e {
                    assert_eq!(x.row.id, 1204020010);
                    close(x.damage_bonus, 1.95); // Vibrato, Hecate, Empyrean Anthem
                    close(x.stats.stats[CritDmg], if node >= 3 { 2.24 } else { 1.94 });
                    let mut full = *x;
                    full.damage_reduction = 0.;
                    close(
                        x.damage(&enemy()).unwrap().expected,
                        full.damage(&enemy()).unwrap().expected
                            * if x.count == 4 { 0.5 } else { 1. },
                    );
                    counts.push(x.count);
                }
            },
        );
        assert_eq!(
            counts,
            match node {
                0 => vec![2],
                1..=3 => vec![2, 2],
                4 => vec![2, 2, 1],
                _ => vec![2, 2, 1, 4],
            }
        );
        close(h.damage_bonus, 0.25);
        close(h.multiplier_increase, 0.);
        close(h.stats.stats[FusionDmg], 0.12);
        close(
            h.stats.stats[AtkPct],
            0.98725 + if node == 6 { 0.20 } else { 0. },
        );
        close(h.stats.stats[EnergyRegen], 1.74);
    }
    s.weapons[0].weapon_id = 21_030_015;
    s.weapons[0].rank = 1;
    let h = resolve(&b, &s, 1204020010, &[], |_| {});
    close(h.stats.stats[EnergyRegen], 1.868);
}

#[test]
fn static_mist_buffs_the_incoming_resonator() {
    let (b, mut s) = fixture(1204);
    s.weapons[0].weapon_id = 21_030_015;
    s.weapons[0].rank = 1;
    let (_, augusta) = fixture(1306);
    let h = entry(1306, 1306001001, 1204, &[("weapon-21030015-atk_pct", 1)]);
    let hit = EffectPlan::new(&b, &[1306, 1204], &h)
        .unwrap()
        .resolve(&[build(&b, &s), build(&b, &augusta)], |_| {})
        .unwrap();
    close(hit.stats.stats[AtkPct], 0.70);
}
