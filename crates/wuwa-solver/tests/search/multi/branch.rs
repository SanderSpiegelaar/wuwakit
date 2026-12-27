// Conflict case adapted from Wuthering Tools (GPL-3.0), tests/calculator/teamOptimizer.test.ts
// https://github.com/ryanbenson/wuthering-waves-optimizer/tree/af622fe26a340b91c930062759bd2e4b124762cb
// 2026-12-27: replace fixed scores with seeded gear and an exhaustive two-squad oracle.
use super::*;
use wuwakit_schema::bundle::effects::{EffectSource, EffectTarget};

#[test]
fn shared_echo_is_worth_more_on_a_lower_scoring_support() {
    let (mut b, mut s) = small(3);
    let dealer = AUGUSTA + 10000;
    let support = AUGUSTA + 20000;
    b.scenarios
        .iter_mut()
        .find(|t| t.id == "team-1")
        .unwrap()
        .resonator_ids
        .push(support);
    b.resonator_defaults
        .iter_mut()
        .find(|d| d.resonator_id == support)
        .unwrap()
        .score = DefaultScore::StatWeights {
        weights: [(HpFlat, 1.)].into(),
    };
    let mut buff = b.entities.resonators[0].entity.effects[1].clone();
    buff.id = "team-atk".into();
    buff.source = EffectSource::Sonata { pieces: 2 };
    buff.target = EffectTarget::Team;
    buff.activation = Activation::Always {};
    buff.max_stacks_by_node = None;
    buff.effect = EffectKind::StatBonus {
        stat: AtkPct,
        amount: EffectValue::Fixed { value: 200. },
    };
    let set = b
        .entities
        .sonatas
        .iter_mut()
        .find(|set| set.id == 20)
        .unwrap();
    set.piece_thresholds = vec![2];
    set.entity.effects = vec![buff];
    s.echoes.drain(..3);
    s.echoes.push(copy(&s.echoes[0], 991));
    s.echoes[2].sonata_id = 3;
    s.echoes[2].substats = vec![data::roll(HpFlat, 500.)];
    s.echoes[1].substats.clear();
    let mut seed = 42u64;
    for case in 0..6 {
        if case == 5 {
            // 13 interchangeable weapons give 4 × 10 × 13³ combinations,
            // beyond the previous exact limit without changing the DPS oracle.
            for id in 100..110 {
                let mut weapon = data::fixture().1.weapons.pop().unwrap();
                weapon.instance_id = Uuid::from_u128(id);
                weapon.weapon_id = s.weapons[0].weapon_id;
                weapon.owner = EquipmentOwner::Unequipped;
                s.weapons.push(weapon);
            }
        }
        let rule = |i: usize, cost_limit| {
            (
                s.resonators[i].resonator_id,
                Search {
                    cost_limit,
                    ..Default::default()
                },
            )
        };
        let left = [rule(0, 1)];
        let right = [rule(1, 0), rule(2, 2)];
        let teams = [
            Squad {
                weight: 2.,
                overrides: &left,
                ..squad("team-0")
            },
            Squad {
                overrides: &right,
                ..squad("team-1")
            },
        ];

        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
        s.echoes[0].substats = vec![data::roll(AtkPct, 6. + (seed >> 32) as f64 % 5.)];
        let build = |i: usize, ids: &[usize]| {
            let echoes = ids.iter().map(|&j| &s.echoes[j]).collect::<Vec<_>>();
            Build::new(&b, &s.resonators[i], &s.weapons[i], &echoes).unwrap()
        };
        let a = ScenarioPlan::new(&b, AUGUSTA, "team-0", None)
            .unwrap()
            .for_team();
        let z = ScenarioPlan::new(&b, dealer, "team-1", None)
            .unwrap()
            .for_team();
        let mut oracle = 0_f64;
        let choices: &[&[usize]] = &[
            &[],
            &[0],
            &[1],
            &[2],
            &[0, 1],
            &[1, 0],
            &[0, 2],
            &[2, 0],
            &[1, 2],
            &[2, 1],
        ];
        for &first in &choices[..4] {
            let dps = a.score(&[build(0, first)]).unwrap();
            for &second in choices {
                if first.iter().any(|id| second.contains(id)) {
                    continue;
                }
                oracle =
                    oracle.max(2. * dps + z.score(&[build(1, &[]), build(2, second)]).unwrap());
            }
        }
        let result = MultiSearch::new(&b, &s, &teams).unwrap().finish().unwrap();
        replay(&s, &result);
        let MultiTeamResult::Found { squads, loadouts } = result else {
            unreachable!()
        };
        assert_eq!(
            oracle,
            2. * squads[0].optimal_conflict_free_dps + squads[1].optimal_conflict_free_dps
        );
        assert!(squads[0].optimal_conflict_free_dps < a.score(&[build(0, &[0])]).unwrap());
        let chosen = &loadouts
            .iter()
            .find(|l| l.resonator_id == support)
            .unwrap()
            .echo_instance_ids;
        for e in &s.echoes[..2] {
            assert!(chosen.contains(&Some(e.instance_id)));
        }
        assert!(
            build(2, &[0, 1]).final_stats().unwrap().hp()
                < build(2, &[0, 2]).final_stats().unwrap().hp()
        );
    }
}
