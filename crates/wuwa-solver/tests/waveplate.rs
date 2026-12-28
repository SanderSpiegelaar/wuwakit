use wuwakit_schema::{
    GameDataBundle, MaterialBalance, ValidationCode,
    bundle::{
        entities::Forte,
        upgrade_costs::{ExpKind, SynthesisRecipe, UpgradeCost, UpgradeTarget},
        yields::{ActivityYield, MaterialYield},
    },
    parse_bundle,
};
use wuwakit_solver::waveplate::{Cost, estimate};

fn item(item_id: u32, quantity: u64) -> MaterialBalance {
    MaterialBalance { item_id, quantity }
}

fn fixture() -> (GameDataBundle, UpgradeCost) {
    let mut b = parse_bundle(include_str!("../../../tests/golden/bundle/valid.json")).unwrap();
    let mut step = b.upgrade_costs.steps.pop().unwrap();
    step.target = UpgradeTarget::Forte {
        resonator_id: 1,
        forte: Forte::Skill,
        to_level: 2,
    };
    step.exp = 0;
    step.shell_credits = 0;
    b.upgrade_costs.synthesis.clear();
    (b, step)
}

#[test]
fn shared_drops_use_the_larger_run_count_and_keep_free_needs() {
    let (mut b, mut step) = fixture();
    step.materials = vec![item(7, 6), item(6, 3)];
    step.shell_credits = 201;
    b.yields[0].drops.push(MaterialYield {
        item_id: 2,
        expected_quantity_per_run: 100.,
        source: "fixture".into(),
    });
    let balances = [item(7, 1), item(6, 0)];
    let result = estimate(&b, &step, &balances).unwrap();
    // Five gems at 1.5/run need four runs. Credits need three of those same runs.
    assert_eq!(result.cost, Cost::Estimated { waveplates: 160 });
    assert_eq!(result.runs[&8], 4);
    assert_eq!(result.also_needed, [item(6, 3)]);
    assert_eq!(result.assumed_zero, [2]);
    step.materials.reverse();
    b.yields[0].drops.reverse();
    assert_eq!(estimate(&b, &step, &balances).unwrap(), result);
}

#[test]
fn a_material_from_several_activities_uses_runs_that_are_needed_anyway() {
    let (mut b, mut step) = fixture();
    // Three gems at 1.5 per run and 201 credits at 100 per run.
    step.materials = vec![item(7, 3)];
    step.shell_credits = 201;
    b.yields[0].drops.push(MaterialYield {
        item_id: 2,
        expected_quantity_per_run: 100.,
        source: "fixture".into(),
    });
    let mut other = b.yields[0].clone();
    other.activity_id = 1;
    other.drops.remove(0);
    b.yields.push(other);
    let result = estimate(&b, &step, &[]).unwrap();
    assert_eq!(result.cost, Cost::Estimated { waveplates: 120 });
    assert_eq!(result.runs, [(8, 3)].into());
}

#[test]
fn only_surplus_moves_up_and_no_unit_pays_twice() {
    let (mut b, mut step) = fixture();
    step.materials = vec![item(7, 1), item(9, 1), item(6, 2)];
    b.upgrade_costs.synthesis = [(7, 9), (6, 7)]
        .map(|(input_item_id, output_item_id)| SynthesisRecipe {
            input_item_id,
            output_item_id,
            input_count_per_output: 3,
        })
        .into();
    let price = |n| estimate(&b, &step, &[item(6, n)]).unwrap().cost;
    // Two ore reserved, three for a gem, nine for the last tier.
    assert_eq!(price(14), Cost::Estimated { waveplates: 0 });
    assert_eq!(
        price(13),
        Cost::NotRankable {
            missing_yields: vec![item(9, 1)],
            missing_exp: None
        }
    );
    let full = estimate(&b, &step, &step.materials).unwrap();
    assert_eq!(full.cost, Cost::Estimated { waveplates: 0 });
    assert!(full.assumed_zero.is_empty());
    let rich = [item(9, u64::MAX), item(6, 1), item(7, 1)];
    let result = estimate(&b, &step, &rich).unwrap();
    assert_eq!(result.also_needed, [item(6, 1)]);
    assert_eq!(result.cost, Cost::Estimated { waveplates: 0 });
}

#[test]
fn expected_lower_tier_drops_pay_for_the_higher_tier() {
    let (mut b, mut step) = fixture();
    step.materials = vec![item(9, 2)];
    b.upgrade_costs.synthesis = vec![SynthesisRecipe {
        input_item_id: 7,
        output_item_id: 9,
        input_count_per_output: 3,
    }];
    let drop = |item_id, expected_quantity_per_run| MaterialYield {
        item_id,
        expected_quantity_per_run,
        source: "fixture".into(),
    };
    b.yields[0].drops = vec![drop(7, 1.5), drop(9, 0.25)];
    let result = estimate(&b, &step, &[]).unwrap();
    // Four runs give one direct drop and six inputs. Eight runs would ignore the inputs.
    assert_eq!(result.runs, [(8, 4)].into());
    // The expected drops of those runs are enough when the player enters them.
    let drops = [item(7, 6), item(9, 1)];
    assert_eq!(
        estimate(&b, &step, &drops).unwrap().cost,
        Cost::Estimated { waveplates: 0 }
    );
}

#[test]
fn another_owned_exp_item_never_raises_the_cost() {
    let (mut b, mut step) = fixture();
    step.target = UpgradeTarget::ResonatorLevel {
        resonator_id: 1,
        to_level: 10,
    };
    step.materials.clear();
    step.exp = 1300;
    let base = b.upgrade_costs.exp_items[0].clone();
    let exp = |item_id, exp_per_item, fee| {
        let mut i = base.clone();
        (i.kind, i.item_id) = (ExpKind::Resonator, item_id);
        (i.exp_per_item, i.shell_credits_per_item) = (exp_per_item, Some(fee));
        i
    };
    b.upgrade_costs.exp_items = vec![exp(7, 1000, 350), exp(9, 3000, 1050)];
    for small in [0, 1] {
        let result = estimate(&b, &step, &[item(9, 1), item(7, small), item(2, 1050)]).unwrap();
        assert_eq!(result.cost, Cost::Estimated { waveplates: 0 });
        assert_eq!(result.requirements, [item(2, 1050), item(9, 1)]);
    }
    let two = estimate(&b, &step, &[item(9, 1), item(7, 2), item(2, 700)]).unwrap();
    assert_eq!(two.requirements, [item(2, 700), item(7, 2)]);
    // Three of the middle size beat one large item plus one middle item.
    step.exp = 8200;
    b.upgrade_costs.exp_items = vec![exp(9, 3000, 1050), exp(6, 8000, 2800)];
    for large in [0, 1] {
        let balances = [item(9, 3), item(6, large), item(2, 3150)];
        let result = estimate(&b, &step, &balances).unwrap();
        assert_eq!(result.cost, Cost::Estimated { waveplates: 0 });
        assert_eq!(result.requirements, [item(2, 3150), item(9, 3)]);
    }
}

fn exp_fixture(exp: u32, large_fee: u32) -> (GameDataBundle, UpgradeCost) {
    let (mut b, mut step) = fixture();
    step.materials.clear();
    step.shell_credits = 0;
    step.exp = exp;
    let size = |item_id, exp_per_item, fee| {
        let mut i = b.upgrade_costs.exp_items[0].clone();
        (i.item_id, i.exp_per_item, i.shell_credits_per_item) = (item_id, exp_per_item, Some(fee));
        i
    };
    b.upgrade_costs.exp_items = vec![size(7, 1000, 350), size(9, 3000, large_fee)];
    (b, step)
}

fn activity(
    b: &GameDataBundle,
    activity_id: u32,
    waveplates_per_run: u16,
    drops: &[(u32, f64)],
) -> ActivityYield {
    let mut activity = b.yields[0].clone();
    (activity.activity_id, activity.waveplates_per_run) = (activity_id, waveplates_per_run);
    activity.drops = drops
        .iter()
        .map(|&(item_id, expected_quantity_per_run)| MaterialYield {
            item_id,
            expected_quantity_per_run,
            source: "fixture".into(),
        })
        .collect();
    activity
}

#[test]
fn mixed_exp_drops_are_priced_by_their_combined_exp() {
    let (mut b, step) = exp_fixture(4000, 1050);
    b.yields = vec![activity(&b, 8, 40, &[(7, 1.), (9, 1.)])];
    let result = estimate(&b, &step, &[item(2, 10_000)]).unwrap();
    // One 40-Waveplate run drops both sizes for 4000 EXP.
    assert_eq!(result.cost, Cost::Estimated { waveplates: 40 });
    assert_eq!(result.runs, [(8, 1)].into());
    assert_eq!(result.requirements, [item(2, 1400), item(7, 1), item(9, 1)]);
}

#[test]
fn an_exp_mix_is_chosen_by_the_cost_of_the_whole_step() {
    let (mut b, step) = exp_fixture(4000, 1050);
    // The other activity also pays the credits.
    for id in [1, 10] {
        b.yields = vec![
            activity(&b, 8, 40, &[(7, 1.), (9, 1.)]),
            activity(&b, id, 40, &[(9, 2.), (2, 4000.)]),
        ];
        let result = estimate(&b, &step, &[]).unwrap();
        assert_eq!(result.cost, Cost::Estimated { waveplates: 40 });
        assert_eq!(result.runs, [(id, 1)].into());
    }
}

#[test]
fn an_exp_mix_keeps_the_activity_that_made_it_cheap() {
    let (mut b, step) = exp_fixture(4000, 1050);
    b.yields = vec![
        activity(&b, 8, 40, &[(7, 1.), (9, 1.)]),
        activity(&b, 10, 30, &[(7, 1.)]),
        activity(&b, 11, 30, &[(9, 1.)]),
        activity(&b, 12, 40, &[(9, 2.)]),
    ];
    let result = estimate(&b, &step, &[item(2, 10_000)]).unwrap();
    assert_eq!(result.cost, Cost::Estimated { waveplates: 40 });
}

#[test]
fn equal_exp_mixes_use_the_payable_fee() {
    let (mut b, step) = exp_fixture(3000, 1100);
    b.yields = vec![activity(&b, 8, 40, &[(7, 3.), (9, 1.)])];
    let result = estimate(&b, &step, &[item(2, 1050)]).unwrap();
    assert_eq!(result.cost, Cost::Estimated { waveplates: 40 });
}

#[test]
fn farmed_exp_only_uses_the_owned_items_it_needs() {
    let (mut b, step) = exp_fixture(6000, 1050);
    b.yields = vec![activity(&b, 8, 40, &[(7, 1.), (9, 1.)])];
    let balances = [item(2, 2100), item(7, 1), item(9, 1)];
    let result = estimate(&b, &step, &balances).unwrap();
    // Two large items are enough. Using the small ones too would cost more credits.
    assert_eq!(result.cost, Cost::Estimated { waveplates: 40 });
    assert_eq!(result.requirements, [item(2, 2100), item(9, 2)]);
}

#[test]
fn an_unused_activity_with_unsupported_precision_is_ignored() {
    let (mut b, mut step) = fixture();
    step.materials = vec![item(7, 1)];
    b.yields = vec![
        activity(&b, 8, 40, &[(7, 1.)]),
        activity(&b, 10, 40, &[(9, 1e-20)]),
    ];
    let result = estimate(&b, &step, &[]).unwrap();
    assert_eq!(result.cost, Cost::Estimated { waveplates: 40 });
}

#[test]
fn positive_decimal_yield_keeps_its_material_source() {
    let (mut b, mut step) = fixture();
    step.materials = vec![item(7, 1)];
    b.yields[0].sample_size = 400;
    b.yields[0].drops = vec![MaterialYield {
        item_id: 7,
        expected_quantity_per_run: 0.0038910505836575876,
        source: "fixture".into(),
    }];
    let result = estimate(&b, &step, &[]).unwrap();
    assert_eq!(result.cost, Cost::Estimated { waveplates: 10_280 });
    assert_eq!(result.runs, [(8, 257)].into());
}

#[test]
fn unsupported_yield_precision_is_reported() {
    let (mut b, mut step) = fixture();
    step.materials = vec![item(7, 1)];
    b.yields[0].sample_size = 400;
    b.yields[0].drops = vec![MaterialYield {
        item_id: 7,
        expected_quantity_per_run: 1e-20,
        source: "fixture".into(),
    }];
    let error = estimate(&b, &step, &[]).unwrap_err();
    assert_eq!(error.code, ValidationCode::InvalidField);
    assert_eq!(error.path, "yields");
    assert_eq!(error.message, "Unsupported yield precision");
}

#[test]
fn level_exp_uses_matching_whole_items_and_charges_even_owned_items() {
    let (mut b, mut step) = fixture();
    step.target = UpgradeTarget::WeaponLevel {
        weapon_id: 1,
        to_level: 2,
    };
    step.materials.clear();
    step.exp = 201;
    step.shell_credits = 5;
    let mut weapon = b.upgrade_costs.exp_items[0].clone();
    weapon.kind = ExpKind::Weapon;
    weapon.item_id = 10;
    b.upgrade_costs.exp_items.push(weapon);
    let balances = [item(7, 99), item(10, 2), item(2, 34)];
    let result = estimate(&b, &step, &balances).unwrap();
    assert_eq!(
        result.cost,
        Cost::NotRankable {
            missing_yields: vec![],
            missing_exp: Some((ExpKind::Weapon, 1))
        }
    );
    b.yields[0].drops[0].item_id = 10;
    assert_eq!(
        estimate(&b, &step, &balances).unwrap().cost,
        Cost::NotRankable {
            missing_yields: vec![item(2, 1)],
            missing_exp: None,
        }
    );
    let result = estimate(&b, &step, &[item(10, 2), item(2, 35)]).unwrap();
    assert_eq!(result.cost, Cost::Estimated { waveplates: 40 });
    assert_eq!(result.requirements, [item(2, 35), item(10, 3)]);
}

#[test]
#[ignore = "set WUWA_BUNDLE to a local game-data.json without sourced yields"]
fn real_bundle_without_yields() {
    let json = std::fs::read_to_string(std::env::var("WUWA_BUNDLE").unwrap()).unwrap();
    let b = parse_bundle(&json).unwrap();
    assert!(b.yields.is_empty());
    assert!(!b.upgrade_costs.steps.is_empty());
    for step in &b.upgrade_costs.steps {
        let result = estimate(&b, step, &[]).unwrap();
        assert!(
            matches!(result.cost, Cost::NotRankable { missing_yields, missing_exp }
            if !missing_yields.is_empty() || missing_exp.is_some()),
            "{:?}",
            step.target
        );
    }
}
