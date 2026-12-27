use serde::{Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use wuwakit_schema::{
    Bottleneck, BuildResult, ExactTuning, FullTuning, ItemMove, TuningResult, ValidationCode,
    validate_echo_json,
};

fn round_trip<T: DeserializeOwned + Serialize>(wire: Value) {
    let result: T = serde_json::from_value(wire.clone()).unwrap();
    assert_eq!(json!(result), wire);
}

const ID: &str = "00000000-0000-0000-0000-000000000001";

#[test]
fn found_build_preserves_slots_and_signed_change() {
    for current in [
        json!({"currentDps": 100.0, "dpsGainPct": -2.0}),
        json!({"currentDps": 0.0, "dpsGainPct": null}),
        json!(null),
    ] {
        round_trip::<BuildResult>(json!({
            "outcome": "found", "current": current, "proposedDps": 98.0,
            "shortlistTruncated": true,
            "loadout": {"resonatorId": 1, "weaponInstanceId": ID,
                "echoInstanceIds": ["00000000-0000-0000-0000-000000000002", null, null, null, null]}
        }));
    }
}

#[test]
fn failed_searches_have_only_their_tag() {
    for outcome in [
        "nothingFoundWithinShortlist",
        "infeasible",
        "unsupportedResonator",
    ] {
        round_trip::<BuildResult>(json!({"outcome": outcome}));
        assert!(
            serde_json::from_value::<BuildResult>(json!({
                "outcome": outcome, "currentDps": 1.0
            }))
            .is_err()
        );
    }
}

#[test]
fn item_moves_include_the_bag_and_both_item_kinds() {
    round_trip::<ItemMove>(
        json!({"itemKind":"echo","instanceId":ID,"from":null,"to":1,"toSlot":1}),
    );
    round_trip::<ItemMove>(json!({"itemKind":"echo","instanceId":ID,"to":1,"toSlot":5}));
    round_trip::<ItemMove>(json!({"itemKind":"weapon","instanceId":ID,"from":1,"to":null}));
}

#[test]
fn bottlenecks_have_issue_specific_values() {
    round_trip::<Bottleneck>(json!({
        "issue":"ER_SHORTFALL","resonator":1,"current":105.0,"target":120.0
    }));
    round_trip::<Bottleneck>(json!({
        "issue":"SUBOPTIMAL_WEAPON_ASSIGNMENT","resonator":2,"instanceId":ID,"deltaPct":3.0
    }));
}

#[test]
fn tuning_keeps_odds_errors_and_costs_per_horizon() {
    let next = json!({
        "noBaseline":false,"estimated":false,"shortlistTruncated":true,
        "upgradeProbability":0.1,"expectedGainPct":0.5,
        "expectedTuners":10,"expectedEchoExp":0,"echoExpEstimated":false
    });
    let mut full = json!({
        "noBaseline":false,"estimated":true,"shortlistTruncated":true,
        "upgradeProbability":0.4,"expectedGainPct":2.0,
        "upgradeProbabilityStandardError":0.004,"expectedGainPctStandardError":0.01,
        "expectedTuners":30,"expectedEchoExp":5000,"echoExpEstimated":true
    });
    let none = json!({
        "noBaseline":true,"estimated":false,"shortlistTruncated":false,
        "expectedTuners":10,"expectedEchoExp":0,"echoExpEstimated":false
    });
    let advice = json!({
        "outcome":"advice","instanceId":ID,"verdict":null,"fits":[
            {"resonatorId":1,"nextTune":next,"fullTuning":full},
            {"resonatorId":2,"nextTune":none,"fullTuning":none}]
    });
    round_trip::<TuningResult>(advice.clone());
    let errors = validate_echo_json(&advice.to_string()).unwrap_err();
    assert!(
        errors
            .iter()
            .any(|e| e.code == ValidationCode::UnknownField)
    );
    round_trip::<FullTuning>(next);
    assert!(serde_json::from_value::<ExactTuning>(full.clone()).is_err());
    full.as_object_mut()
        .unwrap()
        .remove("expectedGainPctStandardError");
    assert!(serde_json::from_value::<FullTuning>(full).is_err());
}

#[test]
fn no_baseline_excludes_upgrade_probability() {
    let mut value = json!({
        "noBaseline":true,"estimated":false,"shortlistTruncated":false,
        "expectedTuners":10,"expectedEchoExp":0,"echoExpEstimated":false
    });
    round_trip::<ExactTuning>(value.clone());
    round_trip::<FullTuning>(value.clone());
    value["upgradeProbability"] = json!(0.0);
    assert!(serde_json::from_value::<ExactTuning>(value.clone()).is_err());
    assert!(serde_json::from_value::<FullTuning>(value).is_err());
}

#[test]
fn unavailable_tuning_has_no_roll() {
    for outcome in ["fullyTuned", "noTuningData"] {
        round_trip::<TuningResult>(json!({"outcome":outcome}));
    }
}
