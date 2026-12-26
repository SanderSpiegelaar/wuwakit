use super::*;

#[test]
fn blossom_mark_and_harvest_by_sequence() {
    let (b, mut s) = fixture(1503);
    for node in 0..=6 {
        s.resonators[0].resonance_chain = node;
        let mut marks = 0;
        let h = resolve(
            &b,
            &s,
            1503608014,
            &[
                ("verina-outro", 1),
                ("verina-gift", 1),
                ("verina-spectro", 1),
                ("verina-low-hp", 1),
                ("verina-harvest", 1),
                ("verina-mark", 1),
                ("sonata-14-atk_pct", 1),
                ("main_slot-6000060-atk_pct", 1),
                ("main_slot-6000060-energy_regen", 1),
            ],
            |e| {
                if let Event::Extra(x) = e {
                    assert_eq!(x.row.id, 1503031013);
                    close(x.damage_bonus, 0.);
                    close(x.deepen, 0.15);
                    marks += x.count;
                }
            },
        );
        assert_eq!(marks, if node == 6 { 2 } else { 1 });
        close(h.stats.stats[AtkPct], 0.93);
        close(h.stats.stats[EnergyRegen], 2.2584);
        close(
            h.stats.stats[HealingBonus],
            if node >= 5 { 0.42 } else { 0.22 },
        );
        close(h.stats.stats[SpectroDmg], if node >= 4 { 0.15 } else { 0. });
        close(h.deepen, 0.15);
        close(h.damage_bonus, if node == 6 { 0.20 } else { 0. });
        close(h.multiplier_increase, 0.);
    }
    s.weapons[0].weapon_id = 21_050_036;
    s.weapons[0].rank = 1;
    let h = resolve(
        &b,
        &s,
        1503608014,
        &[("weapon-21050036-atk_pct", 1)],
        |_| {},
    );
    close(h.stats.stats[AtkPct], 0.62);
    close(h.stats.stats[HpPct], 0.12);
}
