#[path = "data/augusta.rs"]
mod augusta;
use wuwakit_formulas::effects::*;
use wuwakit_schema::{
    GameDataBundle, SolverSnapshot,
    StatKey::*,
    bundle::{effects::*, entities::*, scenarios::*},
};

const ID: u32 = 1306;
fn fixture() -> (GameDataBundle, SolverSnapshot, ScenarioHit) {
    let (mut b, s) = augusta::fixture();
    let e = &mut b.entities;
    let r = &mut e.resonators[0];
    r.entity.effects.clear();
    r.hits[0].forte = Some(Forte::Liberation);
    r.hits[0].id = 42;
    e.weapons[0].entity.effects.clear();
    for x in &mut e.sonatas {
        x.entity.effects.clear();
    }
    for x in &mut e.echoes {
        x.entity.effects.clear();
    }
    (
        b,
        s,
        ScenarioHit {
            resonator_id: ID,
            hit: HitReference::Resonator { hit_id: 42 },
            count: 8,
            active_buffs: vec![],
        },
    )
}
fn effect(id: &str, effect: EffectKind) -> CombatEffect {
    CombatEffect {
        id: id.into(),
        label: id.into(),
        source: EffectSource::Kit {},
        target: EffectTarget::Wearer,
        max_stacks: 1,
        max_stacks_by_node: None,
        activation: Activation::Always {},
        effect,
    }
}
fn conditional(mut e: CombatEffect) -> CombatEffect {
    e.activation = Activation::Conditional {
        condition: "during skill".into(),
        default_stacks: 0,
    };
    e
}
fn buff(id: &str, provider: u32, stacks: u16) -> ActiveBuff {
    ActiveBuff {
        effect_id: id.into(),
        provider_resonator_id: provider,
        provider_weapon_rank: None,
        without_inherent_skill: None,
        stacks,
    }
}
fn fixed(value: f64) -> EffectValue {
    EffectValue::Fixed { value }
}
fn atk() -> EffectKind {
    EffectKind::StatBonus {
        stat: AtkPct,
        amount: fixed(10.),
    }
}
fn single<'a>(b: &'a GameDataBundle, s: &'a SolverSnapshot, h: &ScenarioHit) -> ResolvedHit<'a> {
    let build = Build::new(b, &s.resonators[0], &s.weapons[0], &[]).unwrap();
    EffectPlan::new(b, &[ID], h)
        .unwrap()
        .resolve(&[build], |_| {})
        .unwrap()
}
fn close(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-9, "{a} != {b}");
}

#[test]
fn stat_bonus_uses_floored_bases_and_conditional_defaults() {
    let (mut b, s, mut h) = fixture();
    let mut e = effect(
        "hp",
        EffectKind::StatBonus {
            stat: HpPct,
            amount: fixed(20.),
        },
    );
    e.activation = Activation::Conditional {
        condition: "test".into(),
        default_stacks: 1,
    };
    b.entities.resonators[0].entity.effects = vec![effect("atk", atk()), e];
    let result = single(&b, &s, &h);
    close(result.stats.atk(), 1137. * 1.16);
    close(result.stats.hp(), 10300. * 1.2);
    h.active_buffs.push(buff("hp", ID, 0));
    close(single(&b, &s, &h).stats.hp(), 10300.);
}

#[test]
fn stack_limit_follows_highest_unlocked_node() {
    let (mut b, mut s, mut h) = fixture();
    let mut e = conditional(effect("atk", atk()));
    e.max_stacks_by_node = Some(vec![
        NodeStackLimit {
            node: 2,
            max_stacks: 3,
        },
        NodeStackLimit {
            node: 5,
            max_stacks: 5,
        },
    ]);
    b.entities.resonators[0].entity.effects.push(e);
    h.active_buffs.push(buff("atk", ID, 5));
    for (chain, expected) in [(0, 1.16), (4, 1.36), (6, 1.56)] {
        s.resonators[0].resonance_chain = chain;
        close(single(&b, &s, &h).stats.atk(), 1137. * expected);
    }
}

#[test]
fn damage_bonus_requires_coordinated_hit() {
    let (mut b, s, h) = fixture();
    b.entities.resonators[0].entity.effects.push(effect(
        "bonus",
        EffectKind::DamageBonus {
            scope: DamageScope::Coordinated {},
            amount_pct: fixed(20.),
        },
    ));
    close(single(&b, &s, &h).damage_bonus, 0.);
    b.entities.resonators[0].hits[0].coordinated = Some(true);
    close(single(&b, &s, &h).damage_bonus, 0.2);
}

#[test]
fn multiplier_increase_is_separate_from_bonus() {
    let (mut b, s, h) = fixture();
    b.entities.resonators[0].entity.effects.push(effect(
        "multi",
        EffectKind::MultiplierIncrease {
            hit_ids: vec![42],
            amount_pct: 25.,
        },
    ));
    let hit = single(&b, &s, &h);
    close(hit.multiplier_increase, 0.25);
    close(hit.damage_bonus, 0.);
}

#[test]
fn outro_deepens_heavy_liberation_for_incoming_only() {
    let (mut b, s, mut h) = fixture();
    let mut e = conditional(effect(
        "outro",
        EffectKind::Deepen {
            scope: DamageScope::Category {
                category: DamageCategory::Heavy,
            },
            amount_pct: fixed(38.),
        },
    ));
    e.source = EffectSource::Outro {};
    e.target = EffectTarget::Incoming;
    b.entities.resonators[0].entity.effects.push(e);
    h.active_buffs.push(buff("outro", ID, 1));
    close(single(&b, &s, &h).deepen, 0.);
    let mut provider = b.entities.resonators[0].clone();
    provider.id = 7;
    b.entities.resonators[0].entity.effects.clear();
    b.entities.resonators.push(provider);
    h.active_buffs[0].provider_resonator_id = 7;
    let build = Build::new(&b, &s.resonators[0], &s.weapons[0], &[]).unwrap();
    close(
        EffectPlan::new(&b, &[ID, 7], &h)
            .unwrap()
            .resolve(&[build], |_| {})
            .unwrap()
            .deepen,
        0.38,
    );
}

#[test]
fn def_ignore_uses_scenario_weapon_rank_for_assumed_teammate() {
    let (mut b, s, mut h) = fixture();
    let w = &mut b.entities.weapons[0];
    w.passive_values_by_rank[3] = vec![PassiveValue {
        value: 18.,
        unit: PassiveUnit::Pct,
    }];
    let mut e = conditional(effect(
        "ignore",
        EffectKind::DefIgnore {
            scope: DamageScope::All {},
            amount_pct: EffectValue::Passive { index: 0 },
        },
    ));
    e.source = EffectSource::Weapon {};
    e.target = EffectTarget::Team;
    w.entity.effects.push(e);
    h.active_buffs.push(buff("ignore", 7, 1));
    h.active_buffs[0].provider_weapon_rank = Some(4);
    let build = Build::new(&b, &s.resonators[0], &s.weapons[0], &[]).unwrap();
    close(
        EffectPlan::new(&b, &[ID, 7], &h)
            .unwrap()
            .resolve(&[build], |_| {})
            .unwrap()
            .def_ignore,
        0.18,
    );
}

#[test]
fn crit_dmg_only_on_named_rows() {
    let (mut b, s, h) = fixture();
    b.entities.resonators[0].entity.effects = [42, 99]
        .map(|id| {
            effect(
                &id.to_string(),
                EffectKind::CritDmg {
                    hit_ids: vec![id],
                    amount_pct: 30.,
                },
            )
        })
        .into();
    close(single(&b, &s, &h).stats.stats[CritDmg], 1.8);
}

#[test]
fn crit_overflow_floors_after_all_rate_bonuses_and_caps() {
    let (mut b, s, h) = fixture();
    b.entities.resonators[0].entity.effects = vec![
        effect(
            "overflow",
            EffectKind::CritOverflow {
                threshold_pct: 100.,
                step_pct: 1.,
                crit_dmg_per_step_pct: 2.,
                cap_pct: 10.,
            },
        ),
        effect(
            "rate",
            EffectKind::StatBonus {
                stat: CritRate,
                amount: fixed(82.),
            },
        ),
    ];
    close(single(&b, &s, &h).stats.stats[CritDmg], 1.56);
    b.entities.resonators[0].levels[0].crit_rate_pct = 20.;
    close(single(&b, &s, &h).stats.stats[CritDmg], 1.60);
}

#[test]
fn crit_overflow_counts_a_step_reached_exactly() {
    let (mut b, s, h) = fixture();
    b.entities.resonators[0].entity.effects.clear();
    let base = single(&b, &s, &h).stats.stats;
    let rate = |value| {
        effect(
            "rate",
            EffectKind::StatBonus {
                stat: CritRate,
                amount: fixed(value),
            },
        )
    };
    // Every split adds up to exactly 120%.
    let missing = 12000. - (base[CritRate] * 10000.).round();
    for tenths in 0..300 {
        let part = f64::from(tenths * 10);
        b.entities.resonators[0].entity.effects = vec![
            rate(part / 100.),
            rate((missing - part) / 100.),
            effect(
                "overflow",
                EffectKind::CritOverflow {
                    threshold_pct: 100.,
                    step_pct: 1.,
                    crit_dmg_per_step_pct: 2.,
                    cap_pct: 100.,
                },
            ),
        ];
        close(single(&b, &s, &h).stats.stats[CritDmg], base[CritDmg] + 0.4);
    }
}

#[test]
fn extra_hits_use_provider_forte_stats_and_self_buffs_once_per_entry() {
    let (mut b, s, mut h) = fixture();
    let (_, mut teammate, _) = fixture();
    teammate.resonators[0].resonator_id = 7;
    teammate.resonators[0].forte.liberation = 2;
    let mut p = b.entities.resonators[0].clone();
    p.id = 7;
    p.levels[0].base_atk_points = 100.;
    p.hits[0].levels.push(HitScaling {
        multiplier_pct: 230.,
        flat_points: 0.,
    });
    let mut extra = conditional(effect(
        "extra",
        EffectKind::ExtraHits {
            hit_id: 42,
            count: 2,
            damage_reduction_pct: 30.,
        },
    ));
    extra.target = EffectTarget::Active;
    extra.max_stacks = 2;
    let mut active = conditional(effect("active", atk()));
    active.target = EffectTarget::Active;
    p.entity.effects = vec![extra, conditional(effect("self", atk())), active];
    b.entities.resonators.push(p);
    h.active_buffs = vec![
        buff("extra", 7, 2),
        buff("self", 7, 1),
        buff("active", 7, 1),
    ];
    let builds =
        [&s, &teammate].map(|a| Build::new(&b, &a.resonators[0], &a.weapons[0], &[]).unwrap());
    let mut extras = vec![];
    let main = EffectPlan::new(&b, &[ID, 7], &h)
        .unwrap()
        .resolve(&builds, |event| {
            if let Event::Extra(hit) = event {
                extras.push(*hit)
            }
        })
        .unwrap();
    close(main.stats.atk(), 1137. * 1.16);
    assert_eq!(extras.len(), 1);
    let x = extras[0];
    assert_eq!((x.resonator_id, x.count), (7, 4));
    close(x.scaling.multiplier_pct, 230.);
    close(x.stats.atk(), 775. * 1.16);
    close(x.damage_reduction, 0.3);
}

#[test]
fn missing_sources_and_unsupported_effects_are_reported_without_changes() {
    let (mut b, s, mut h) = fixture();
    let mut locked = effect("locked", atk());
    locked.source = EffectSource::InherentSkill { node: 1 };
    b.entities.resonators[0].entity.effects = vec![
        locked,
        effect(
            "unknown",
            EffectKind::Unsupported {
                text: "buff".into(),
                reason: "unmodeled".into(),
            },
        ),
    ];
    let mut set = conditional(effect("set", atk()));
    set.source = EffectSource::Sonata { pieces: 5 };
    b.entities.sonatas[3].entity.effects.push(set);
    h.active_buffs.push(buff("set", ID, 1));
    let build = Build::new(&b, &s.resonators[0], &s.weapons[0], &[]).unwrap();
    let mut skipped = vec![];
    let hit = EffectPlan::new(&b, &[ID], &h)
        .unwrap()
        .resolve(&[build], |event| {
            if let Event::Skipped { effect, reason, .. } = event {
                skipped.push((effect.id.as_str(), reason))
            }
        })
        .unwrap();
    close(hit.stats.atk(), 1137. * 1.06);
    assert!(skipped.contains(&("locked", Skip::MissingSource)));
    assert!(skipped.contains(&("set", Skip::MissingSource)));
    assert!(skipped.contains(&("unknown", Skip::Unsupported)));
}

#[test]
fn only_main_echo_supplies_skill_and_bonus() {
    let (mut b, s, mut h) = fixture();
    let mut e = effect("main", atk());
    e.source = EffectSource::MainSlot {};
    b.entities.echoes[0].entity.effects.push(e);
    b.entities.echoes[1].hits_by_rarity.get_mut(&5).unwrap()[0].id = 88;
    for (i, id, bonus) in [(0, 20000101, 0.1), (1, 88, 0.)] {
        h.hit = HitReference::MainEcho {
            echo_id: s.echoes[i].echo_id,
            index: 0,
        };
        let plan = EffectPlan::new(&b, &[ID], &h).unwrap();
        let build = Build::new(
            &b,
            &s.resonators[0],
            &s.weapons[0],
            &[&s.echoes[i], &s.echoes[1 - i]],
        )
        .unwrap();
        let hit = plan.resolve(&[build], |_| {}).unwrap();
        assert_eq!(hit.row.id, id);
        close(hit.stats.atk(), 1137. * (1.06 + bonus) + 290.);
    }
}

#[test]
fn actual_gear_controls_rank_and_sonata_threshold() {
    let (mut b, mut s, mut h) = fixture();
    s.weapons[0].rank = 3;
    let weapon = &mut b.entities.weapons[0];
    weapon.passive_values_by_rank[2] = vec![PassiveValue {
        value: 12.,
        unit: PassiveUnit::Pct,
    }];
    let mut passive = conditional(effect(
        "passive",
        EffectKind::StatBonus {
            stat: AtkPct,
            amount: EffectValue::Passive { index: 0 },
        },
    ));
    passive.source = EffectSource::Weapon {};
    weapon.entity.effects.push(passive);
    h.active_buffs.push(buff("passive", ID, 1));
    let mut set = effect("five", atk());
    set.source = EffectSource::Sonata { pieces: 5 };
    b.entities.sonatas[3].entity.effects.push(set);
    let echoes = s.echoes.iter().collect::<Vec<_>>();
    let plan = EffectPlan::new(&b, &[ID], &h).unwrap();
    for (n, expected) in [(4, 0.12), (5, 0.22)] {
        let gear = &echoes[..n];
        let base = wuwakit_formulas::stats::build_stats(&b, &s.resonators[0], &s.weapons[0], gear)
            .unwrap();
        let build = Build::new(&b, &s.resonators[0], &s.weapons[0], gear).unwrap();
        let result = plan.resolve(&[build], |_| {}).unwrap();
        close(result.stats.atk() - base.atk(), 1137. * expected);
    }
}

#[test]
fn main_slot_extra_uses_echo_row_only_while_equipped_in_front() {
    let (mut b, s, mut h) = fixture();
    let mut extra = conditional(effect(
        "intro",
        EffectKind::ExtraHits {
            hit_id: 20000101,
            count: 1,
            damage_reduction_pct: 0.,
        },
    ));
    extra.source = EffectSource::MainSlot {};
    b.entities.echoes[0].entity.effects.push(extra);
    h.active_buffs.push(buff("intro", ID, 1));
    let plan = EffectPlan::new(&b, &[ID], &h).unwrap();
    for i in [0, 1] {
        let build = Build::new(
            &b,
            &s.resonators[0],
            &s.weapons[0],
            &[&s.echoes[i], &s.echoes[1 - i]],
        )
        .unwrap();
        let mut triggered = None;
        plan.resolve(&[build], |event| {
            if let Event::Extra(hit) = event {
                triggered = Some(hit.row.id)
            }
        })
        .unwrap();
        assert_eq!(triggered, (i == 0).then_some(20000101));
    }
}

#[test]
fn locked_inherent_skill_leaves_only_the_stacks_it_does_not_feed() {
    let (mut b, mut s, mut h) = fixture();
    let mut shields = conditional(effect("shields", atk()));
    shields.max_stacks = 5;
    b.entities.resonators[0].entity.effects.push(shields);
    let base = single(&b, &s, &h).stats.atk();
    for (unlocked, left, expected) in [
        (true, Some(1), 5.),
        (false, Some(1), 1.),
        (false, Some(0), 0.),
        (false, None, 5.),
    ] {
        s.resonators[0].inherent_skills = [unlocked, true];
        h.active_buffs = vec![ActiveBuff {
            without_inherent_skill: left.map(|stacks| LockedStacks { node: 1, stacks }),
            ..buff("shields", ID, 5)
        }];
        close(single(&b, &s, &h).stats.atk() - base, 113.7 * expected);
    }
}
