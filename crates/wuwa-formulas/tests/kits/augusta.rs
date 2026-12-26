// Wuthering Tools by Ryan Benson and contributors (GPL-3.0)
// ryanbenson/wuthering-waves-optimizer@3f0ba84fa68385f545011fa40c25f399db400dae
// cypress/e2e/calculator/data/Augusta/data.ts
// 2026-12-26: Ported config, stats and damage comparisons to Rust. Chain tests are new.
use super::*;

const CROWN: &[(&str, u16)] = &[
    ("augusta-crown", 4),
    ("augusta-crown-crit-dmg", 4),
    ("augusta-crown-crit-rate", 4),
    ("augusta-intro-atk", 1),
    ("augusta-thunder-rage", 1),
];

#[test]
fn crown_and_thunderoar_by_sequence() {
    let (b, mut s) = fixture(1306);
    for node in 0..=6 {
        s.resonators[0].resonance_chain = node;
        let mut rage = 0;
        let h = resolve(&b, &s, 1306211101, CROWN, |e| {
            if let Event::Extra(x) = e {
                assert_eq!(x.row.id, 1306900003);
                close(x.multiplier_increase, 0.);
                rage += x.count;
            }
        });
        let stacks = match node {
            0 => 1.,
            6 => 4.,
            _ => 2.,
        };
        close(h.stats.stats[ElectroDmg], 0.82 + 0.15 * stacks);
        close(
            h.stats.stats[CritRate],
            0.2515 + if node >= 2 { 0.20 * stacks } else { 0. },
        );
        close(
            h.stats.stats[CritDmg],
            1.94 + if node > 0 { 0.15 * stacks } else { 0. } + if node == 6 { 0.1 } else { 0. },
        );
        close(
            h.stats.stats[AtkPct],
            0.60 + if node >= 4 { 0.20 } else { 0. },
        );
        close(h.multiplier_increase, if node >= 3 { 0.25 } else { 0. });
        assert_eq!(rage, if node == 6 { 2 } else { 0 });
    }
    let set = resolve(
        &b,
        &s,
        1306001001,
        &[("sonata-203-atk_pct", 5), ("sonata-203-crit_dmg", 5)],
        |_| {},
    );
    close(set.stats.stats[AtkPct], 0.90);
    close(set.stats.stats[CritDmg], 2.14);
    s.weapons[0].weapon_id = 21_010_015;
    let razor = resolve(
        &b,
        &s,
        1306001001,
        &[("weapon-21010015-liberation_dmg", 3)],
        |_| {},
    );
    close(razor.stats.stats[LiberationDmg], 0.21);
    close(razor.stats.stats[EnergyRegen], 1.128);
}

#[test]
fn wuthering_tools_s6_thunderflare_r1() {
    let (b, mut s) = fixture(1306);
    s.resonators[0].resonance_chain = 6;
    s.echoes[0].main_stat = roll(CritRate, 22.);
    for (echo, substats) in s.echoes.iter_mut().zip([
        [
            (HeavyDmg, 7.9),
            (CritDmg, 16.2),
            (BasicDmg, 7.9),
            (EnergyRegen, 10.),
            (CritRate, 8.7),
        ],
        [
            (HpPct, 8.6),
            (CritDmg, 18.6),
            (AtkFlat, 50.),
            (HpFlat, 430.),
            (CritRate, 8.7),
        ],
        [
            (AtkFlat, 50.),
            (CritDmg, 21.),
            (AtkPct, 7.9),
            (CritRate, 7.5),
            (BasicDmg, 1.9),
        ],
        [
            (CritRate, 9.9),
            (BasicDmg, 8.6),
            (HeavyDmg, 7.9),
            (CritDmg, 19.8),
            (EnergyRegen, 10.),
        ],
        [
            (AtkFlat, 50.),
            (AtkPct, 9.4),
            (HeavyDmg, 10.9),
            (CritRate, 6.9),
            (CritDmg, 15.),
        ],
    ]) {
        echo.substats = substats.map(|(k, v)| roll(k, v)).into();
    }
    let mut buffs = CROWN[..4].to_vec();
    buffs.extend([
        ("weapon-21010046-heavy_dmg", 1),
        ("weapon-21010046-def_ignore-heavy", 5),
    ]);
    let hit = |row| resolve(&b, &s, row, &buffs, |_| {});
    let stats = hit(1306001001).stats;
    close(stats.atk().floor(), 2743.);
    close(stats.hp().floor(), 16175.);
    close(stats.def().floor(), 1112.);
    close(stats.stats[CritRate], 1.6885);
    close(stats.stats[CritDmg], 4.366);
    close(stats.stats[EnergyRegen], 1.2);
    close(stats.stats[ElectroDmg], 1.42);
    close(stats.stats[HeavyDmg], 0.587);
    // WT displays totals per attack. Repeated equal hits use one representative row.
    for (parts, normal, crit) in [
        (&[(1306001001, 1.)][..], 1852., 8086.),
        (&[(1306002001, 2.)], 4319., 18857.),
        (&[(1306003001, 3.)], 6344., 27698.),
        (&[(1306004001, 3.)], 6250., 27285.),
        (&[(1306050001, 3.)], 6314., 27564.),
        (&[(1306200001, 2.)], 3846., 16788.),
        (&[(1306700001, 2.)], 4319., 18857.),
        (&[(1306730001, 2.)], 3846., 16788.),
        (&[(1306210101, 1.)], 3044., 13290.),
        (&[(1306211101, 3.)], 24108., 105256.),
        (&[(1306311101, 2.)], 20292., 88595.),
        (&[(1306710001, 3.)], 6314., 27564.),
        (&[(1306720001, 1.)], 3044., 13290.),
        (&[(1306900003, 2.)], 9073., 39611.),
        (&[(1306301001, 3.)], 19653., 85803.),
        (
            &[(1306640001, 4.), (1306640002, 3.), (1306640004, 1.)],
            49876.,
            217756.,
        ),
        (&[(1306610101, 1.)], 6765., 29533.),
        (
            &[(1306690101, 1.), (1306690102, 10.), (1306690103, 1.)],
            67644.,
            295330.,
        ),
        (&[(1306410001, 2.)], 8338., 36401.),
        (&[(1306411001, 1.), (1306411002, 2.)], 8338., 36402.),
        (&[(1306420102, 1.), (1306420103, 1.)], 49096., 214351.),
        (&[(1306740001, 2.)], 8338., 36401.),
        (&[(1306800001, 2.)], 5956., 26001.),
    ] {
        let mut total = [0.; 3];
        for &(id, n) in parts {
            let d = hit(id).damage(&enemy()).unwrap();
            total[0] += n * d.non_crit;
            total[1] += n * d.crit;
            total[2] += n * d.expected;
        }
        for (value, reference) in total.into_iter().zip([normal, crit, crit]) {
            assert!(
                (value / reference - 1.).abs() < 0.001,
                "{parts:?}: {value} vs {reference}"
            );
        }
    }

    // WT also shows shields and Tune Break, which use separate support and mechanic formulas.
    let mut spin = entry(1306, 1306800001, 1306, &buffs);
    spin.hit = HitReference::MainEcho {
        echo_id: 6000121,
        index: 0,
    };
    let d = EffectPlan::new(&b, &[1306], &spin)
        .unwrap()
        .resolve(&[build(&b, &s)], |_| {})
        .unwrap()
        .damage(&enemy())
        .unwrap();
    close_reference(d, 4., 6632., 28954.);
    buffs.push(("main_slot-6000121-extra_hits", 1));
    let mut summon = None;
    resolve(&b, &s, 1306800001, &buffs, |e| {
        if let Event::Extra(x) = e {
            assert_eq!(x.row.id, 28003102);
            assert_eq!(x.count, 1);
            summon = Some(x.damage(&enemy()).unwrap());
        }
    });
    close_reference(summon.unwrap(), 1., 12132., 52965.);
}
fn close_reference(d: wuwakit_formulas::HitDamage, n: f64, normal: f64, crit: f64) {
    for (value, reference) in [(d.non_crit, normal), (d.crit, crit), (d.expected, crit)] {
        assert!(
            (n * value / reference - 1.).abs() < 0.001,
            "{value} x {n} vs {reference}"
        );
    }
}
