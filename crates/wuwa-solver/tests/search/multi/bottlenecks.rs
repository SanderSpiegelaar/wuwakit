use super::*;
use wuwakit_schema::{Bottleneck, SquadDiagnostic, bundle::effects::EffectTarget};

fn solve(
    b: &GameDataBundle,
    s: &SolverSnapshot,
    rules: &[(u32, Search<'_>)],
) -> Vec<SquadDiagnostic> {
    let teams = [
        Squad {
            overrides: rules,
            ..squad("team-0")
        },
        squad("team-1"),
    ];
    let MultiTeamResult::Found { squads, .. } =
        MultiSearch::new(b, s, &teams).unwrap().finish().unwrap()
    else {
        panic!("expected squads")
    };
    squads
}

#[test]
fn only_below_the_chosen_floor_is_a_shortfall() {
    let (mut b, s) = small(2);
    for default in &mut b.resonator_defaults {
        default.energy_regen_floor_pct = 110.;
    }
    let rules = [(
        AUGUSTA,
        Search {
            energy_regen_floor_pct: Some(100.),
            ..Default::default()
        },
    )];
    let squads = solve(&b, &s, &rules);
    assert!(squads[0].bottlenecks.is_empty());
    assert_eq!(
        squads[1].bottlenecks,
        [Bottleneck::ErShortfall {
            resonator: AUGUSTA + 10000,
            current: 100.,
            target: 110.,
        }]
    );
}

#[test]
fn teammates_stronger_weapon_is_taken() {
    let (mut b, mut s) = small(3);
    b.scenarios
        .iter_mut()
        .find(|t| t.id == "team-0")
        .unwrap()
        .resonator_ids
        .push(AUGUSTA + 20000);
    s.weapons[2].rank = 5;
    s.echoes.clear();
    let squads = solve(&b, &s, &[]);
    assert!(squads[0].bottlenecks.is_empty());
    assert!(!squads[1].bottlenecks.is_empty());
}

#[test]
fn best_free_rank_can_come_from_another_returned_squad() {
    let (b, mut s) = small(3);
    s.weapons[1].rank = 5;
    s.weapons[2].rank = 2;
    let squads = solve(&b, &s, &[]);
    let current = squads[0].current_dps.unwrap();
    let best = squads[1].current_dps.unwrap();
    assert_eq!(
        squads[0].bottlenecks,
        [Bottleneck::SuboptimalWeaponAssignment {
            resonator: AUGUSTA,
            instance_id: s.weapons[1].instance_id,
            delta_pct: (best - current) / current * 100.,
        }]
    );
}

#[test]
fn personal_gain_cannot_offset_lost_team_buff() {
    let (mut b, mut s) = small(3);
    s.echoes.clear();
    let dealer = AUGUSTA + 20000;
    let team = b.scenarios.iter_mut().find(|t| t.id == "team-0").unwrap();
    team.resonator_ids.push(dealer);
    let mut hit = team.hits[0].clone();
    hit.resonator_id = dealer;
    hit.count = 100;
    let mut buff = b.entities.weapons[0].entity.effects[0].clone();
    buff.id = "ally-atk".into();
    buff.target = EffectTarget::Team;
    buff.activation = Activation::Conditional {
        condition: "cast".into(),
        default_stacks: 0,
    };
    buff.effect = EffectKind::StatBonus {
        stat: AtkPct,
        amount: EffectValue::Fixed { value: 100. },
    };
    hit.active_buffs.push(ActiveBuff {
        effect_id: buff.id.clone(),
        provider_resonator_id: AUGUSTA,
        provider_weapon_rank: Some(1),
        without_inherent_skill: None,
        stacks: 1,
    });
    team.hits.push(hit);
    let mut stronger = b.entities.weapons[0].clone();
    stronger.id = 999;
    stronger.entity.effects.clear();
    for level in &mut stronger.levels {
        level.base_atk_points += 300.;
    }
    b.entities.weapons[0].entity.effects.push(buff);
    b.entities.weapons.push(stronger);
    s.weapons[1].weapon_id = 999;
    let plan = ScenarioPlan::new(&b, AUGUSTA, "team-0", None)
        .unwrap()
        .for_team();
    let score = |i: usize| {
        plan.evaluate(&[
            Build::new(&b, &s.resonators[0], &s.weapons[i], &[]).unwrap(),
            Build::new(&b, &s.resonators[2], &s.weapons[2], &[]).unwrap(),
        ])
        .unwrap()
    };
    let (old, trial) = (score(0), score(1));
    assert!(trial.resonators[0].dps > old.resonators[0].dps);
    assert!(trial.team_dps < old.team_dps);
    assert!(
        !solve(&b, &s, &[])[0]
            .bottlenecks
            .iter()
            .any(|issue| matches!(
                issue,
                Bottleneck::SuboptimalWeaponAssignment {
                    resonator: AUGUSTA,
                    ..
                }
            ))
    );
}
