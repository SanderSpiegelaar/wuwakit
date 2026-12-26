#[path = "data/augusta.rs"]
mod augusta;
use augusta::{fixture, roll};
use wuwakit_formulas::stats::{Stats, build_stats};
use wuwakit_schema::{EquipmentOwner, StatKey::*, ValidationCode};

fn close(actual: f64, expected: f64) {
    assert!((actual - expected).abs() < 1e-9, "{actual} != {expected}");
}

#[test]
fn augusta_with_thunderflare_and_five_echoes() {
    let (b, s) = fixture();
    let echoes = s.echoes.iter().collect::<Vec<_>>();
    let build = build_stats(&b, &s.resonators[0], &s.weapons[0], &echoes).unwrap();
    close(
        build.atk(),
        (462. + 675.) * (1. + 0.018 + 0.042 + 2. * 0.18) + 150. + 2. * 100. + 40.,
    );
    close(build.hp(), 10300. * 1.09 + 2. * 2280.);
    close(build.def(), 1112. * 1.10 + 50.);
    close(build.stats[CritRate], (5. + 12.15 + 1.2 + 2.8 + 8.1) / 100.);
    close(build.stats[CritDmg], (150. + 44. + 15.) / 100.);
    close(build.stats[EnergyRegen], 1. + 0.10);
    close(build.stats[ElectroDmg], 0.60);
    assert_eq!(build.sonatas().next().unwrap().pieces, 5);
    assert!(build.sonatas().next().unwrap().reached(5));
}

#[test]
fn distinct_per_sonata_even_with_a_phantom_and_a_duplicate() {
    let (mut b, mut s) = fixture();
    b.entities.sonatas[1].piece_thresholds = vec![2, 5];
    let e = &mut s.echoes;
    e[1].owner = EquipmentOwner::Equipped(1306);
    e[1].slot = Some(1);
    // The Phantom skin has no separate MonsterId in the snapshot.
    assert!(!b.entities.echoes[1].phantoms.is_empty());
    e[2].echo_id = 2;
    e[4].echo_id = 4;
    for echo in e.iter_mut() {
        echo.sonata_id = 2;
    }
    let build = build_stats(
        &b,
        &s.resonators[0],
        &s.weapons[0],
        &[&e[1], &e[2], &e[3], &e[4]],
    )
    .unwrap();
    let set = build.sonatas().next().unwrap();
    assert_eq!(set.pieces, 2);
    assert!(set.reached(2));
    assert!(!set.reached(1));
    assert!(!set.reached(5));
    close(build.stats[ElectroDmg], 0.60);
    e[2].sonata_id = 1;
    let build = build_stats(&b, &s.resonators[0], &s.weapons[0], &[&e[1], &e[2], &e[3]]).unwrap();
    assert!(build.sonatas().any(|set| set.id == 1 && set.reached(1)));
    assert!(build.sonatas().any(|set| set.id == 2 && set.reached(2)));
}

#[test]
fn three_piece_threshold_and_incremental_stats() {
    let (b, mut s) = fixture();
    for e in &mut s.echoes {
        e.sonata_id = 3;
    }
    let e = &s.echoes;
    let mut build =
        build_stats(&b, &s.resonators[0], &s.weapons[0], &[&e[0], &e[1], &e[2]]).unwrap();
    assert!(build.sonatas().next().unwrap().reached(3));
    let before = build.atk();
    let mut delta = Stats::default();
    delta[AtkPct] = 0.10;
    delta[AtkFlat] = 20.;
    build.stats += delta;
    close(build.atk(), before + (462. + 675.) * 0.10 + 20.);
    build.stats -= delta;
    close(build.atk(), before);
}

#[test]
fn empty_build_cuts_bases_but_keeps_fractional_percentages() {
    let (mut b, s) = fixture();
    let row = &mut b.entities.weapons[0].levels[0];
    row.base_atk_points = 387.5;
    row.secondary_stat = roll(AtkPct, 36.45);
    let build = build_stats(&b, &s.resonators[0], &s.weapons[0], &[]).unwrap();
    close(build.atk(), (462. + 387.) * (1. + 0.3645 + 0.06));
    assert_eq!(build.sonatas().count(), 0);
}

#[test]
fn missing_patch_rows_are_errors() {
    let (b, mut s) = fixture();
    let r = &mut s.resonators[0];
    let w = &mut s.weapons[0];
    let e = &mut s.echoes[0];
    r.level = 89;
    assert_eq!(
        build_stats(&b, r, w, &[]).unwrap_err().code,
        ValidationCode::MissingPatchData
    );
    r.level = 90;
    w.ascension = 5;
    assert_eq!(
        build_stats(&b, r, w, &[]).unwrap_err().code,
        ValidationCode::MissingPatchData
    );
    w.ascension = 6;
    e.rarity = 4;
    assert_eq!(
        build_stats(&b, r, w, &[e]).unwrap_err().code,
        ValidationCode::MissingPatchData
    );
}

#[test]
fn selects_both_main_stats_by_cost_rarity_and_level() {
    let (mut b, s) = fixture();
    let rows = &mut b.echo_tables.main_stats;
    let mut row = rows[0].clone();
    row.fixed.value = 149.75;
    row.variable[0].value = 43.95;
    rows[0].level = 24;
    rows.push(row);
    let echo = &s.echoes[0];
    let build = build_stats(&b, &s.resonators[0], &s.weapons[0], &[echo]).unwrap();
    close(build.stats[AtkFlat], 149.75 + 40.);
    close(build.stats[CritDmg], 1.5 + 0.4395);
    assert_eq!(
        build_stats(&b, &s.resonators[0], &s.weapons[0], &[echo; 6])
            .unwrap_err()
            .code,
        ValidationCode::InvalidSlot
    );
}

/// The owner's Overview, Weapon and Echo screens of 2026-12-26. Echo ATK is
/// itself cut, so its true value is up to one higher.
#[test]
fn owner_builds_show_the_same_attack_as_the_game() {
    // Resonator base, weapon base, weapon secondary, extra ATK%, Echo ATK, shown.
    // Augusta's extra 12% is Thunderflare Dominion's unconditional passive.
    for (base, weapon, second, passive, echoes, shown) in [
        (
            412.8201,
            593.4924,
            roll(CritRate, 11.09997),
            0.12,
            925.,
            2171.,
        ),
        (223.146, 350.8044, roll(AtkPct, 15.07491), 0., 596., 1324.),
        (
            301.2471,
            255.9924,
            roll(EnergyRegen, 42.879744),
            0.,
            667.,
            1290.,
        ),
    ] {
        let (mut b, mut s) = fixture();
        b.entities.resonators[0].levels[0].base_atk_points = base;
        let row = &mut b.entities.weapons[0].levels[0];
        row.base_atk_points = weapon;
        row.secondary_stat = second;
        s.resonators[0].minor_nodes = [true; 8];
        let mut build = build_stats(&b, &s.resonators[0], &s.weapons[0], &[]).unwrap();
        build.stats[AtkPct] += passive;
        build.stats[AtkFlat] += echoes;
        let atk = build.atk();
        assert!(atk < shown + 1. && atk + 1. > shown, "{atk} != {shown}");
        // Uncut bases overshoot in every build, whatever the Echo remainder is.
        let exact = (base + weapon) * (1. + build.stats[AtkPct]) + echoes;
        assert!(exact >= shown + 1., "{exact}");
    }
}

#[test]
fn a_weapon_of_another_type_is_refused() {
    let (mut b, s) = fixture();
    b.entities.weapons[0].weapon_type = wuwakit_schema::bundle::entities::WeaponType::Pistols;
    assert_eq!(
        build_stats(&b, &s.resonators[0], &s.weapons[0], &[])
            .unwrap_err()
            .code,
        ValidationCode::WrongWeaponType
    );
}
