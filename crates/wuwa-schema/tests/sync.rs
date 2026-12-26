use serde_json::{Value, json};
use std::fs;
use wuwakit_schema::*;

const PULLS: &str = include_str!("../../../tests/golden/sync/valid/pulls-shared-time.json");

#[test]
fn golden_sync_files() {
    for folder in ["valid", "invalid"] {
        let dir = format!("../../tests/golden/sync/{folder}");
        let mut count = 0;
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let name = path.file_stem().unwrap().to_str().unwrap();
            let input = fs::read_to_string(&path).unwrap();
            let value: Value = serde_json::from_str(&input).unwrap();
            let decoded = match name.split_once('-').unwrap().0 {
                "diff" => {
                    let result = validate_diff_json(&input);
                    if let Err(e) = &result {
                        let index = match name {
                            "diff-251-changes" => None,
                            "diff-id-mismatch" => Some(3),
                            "diff-remove-with-record" | "diff-invalid-slot" => Some(1),
                            _ => Some(0),
                        };
                        assert_eq!(e.index, index, "{name}: {e:?}");
                        if name == "diff-invalid-slot" {
                            assert_eq!(e.error.code, ValidationCode::SlotWithoutOwner);
                            assert_eq!(e.error.path, "changes[1].record.equippedSlot");
                        }
                    }
                    result.ok().map(|v| json!(v))
                }
                "pulls" => {
                    let result = validate_pulls_json(&input);
                    if let Err(e) = &result {
                        let list = if name == "pulls-invalid-outcome" {
                            PullsList::Coverage
                        } else {
                            PullsList::Pulls
                        };
                        assert_eq!((e.list, e.index), (Some(list), Some(0)), "{name}");
                    }
                    result.ok().map(|v| json!(v))
                }
                "manifest" => serde_json::from_str::<LatestManifest>(&input)
                    .ok()
                    .map(|v| json!(v)),
                _ => panic!("Unknown fixture {name}"),
            };
            assert_eq!(decoded, (folder == "valid").then_some(value), "{name}");
            count += 1;
        }
        assert!(count > 0);
    }
}

#[test]
fn request_limits_and_versions_have_no_item_index() {
    assert_eq!(SYNC_BATCH_LIMIT, 250);
    let mut request: Value = serde_json::from_str(PULLS).unwrap();
    request["pulls"] = json!(vec![request["pulls"][0].clone(); SYNC_BATCH_LIMIT]);
    validate_pulls_json(&request.to_string()).unwrap();
    request["pulls"].as_array_mut().unwrap().push(json!({}));
    let error = validate_pulls_json(&request.to_string()).unwrap_err();
    assert_eq!(json!(error), json!({"error":error.error}));
    assert_eq!(error.error.path, "pulls");

    let mut diff: Value = serde_json::from_str(include_str!(
        "../../../tests/golden/sync/invalid/diff-251-changes.json"
    ))
    .unwrap();
    diff["changes"].as_array_mut().unwrap().pop();
    validate_diff_json(&diff.to_string()).unwrap();
    diff["schemaVersion"] = json!(999);
    let error = validate_diff_json(&diff.to_string()).unwrap_err();
    assert_eq!(error.index, None);
    assert_eq!(error.error.code, ValidationCode::UnsupportedSchemaVersion);
}

#[test]
fn private_fields_are_rejected() {
    for key in [
        "player_id",
        "record_id",
        "historyUrl",
        "history_url",
        "playerId",
        "recordId",
        "userId",
    ] {
        for path in ["", "/pulls/1", "/coverage/0"] {
            let mut request: Value = serde_json::from_str(PULLS).unwrap();
            request.pointer_mut(path).unwrap()[key] = json!("redacted");
            assert!(
                validate_pulls_json(&request.to_string()).is_err(),
                "{path}/{key}"
            );
        }
    }
}

#[test]
fn guarantee_is_required_and_nullable() {
    let mut state = json!({"cardPoolType":1, "pity":2, "pityExact":false});
    assert!(serde_json::from_value::<ConveneState>(state.clone()).is_err());
    for guarantee in [json!(null), json!(false), json!(true)] {
        state["guaranteed"] = guarantee;
        let decoded: ConveneState = serde_json::from_value(state.clone()).unwrap();
        assert_eq!(json!(decoded), state);
    }
}

#[test]
fn weapon_and_resonator_use_wos_validation() {
    let id = "10000000-0000-4000-8000-000000000001";
    let mut diff = json!({"schemaVersion":1,"patch":"","batchId":"test","changes":[
        {"kind":"weapon","op":"upsert","id":id,"record":{"instanceId":id,"weaponId":3}},
        {"kind":"resonator","op":"upsert","id":"123","record":{"resonatorId":123}}
    ]});
    validate_diff_json(&diff.to_string()).unwrap();
    diff["changes"][1]["record"]["resonanceChain"] = json!(7);
    let error = validate_diff_json(&diff.to_string()).unwrap_err();
    assert_eq!(error.error.code, ValidationCode::InvalidResonanceChain);
    diff["changes"][0]["record"]["rank"] = json!(0);
    let error = validate_diff_json(&diff.to_string()).unwrap_err();
    assert_eq!(error.error.code, ValidationCode::InvalidRank);
    assert_eq!(error.index, Some(0));
}

#[test]
fn pull_order_and_timestamp_precision() {
    let mut request: Value = serde_json::from_str(PULLS).unwrap();
    request["pulls"].as_array_mut().unwrap().reverse();
    let error = validate_pulls_json(&request.to_string()).unwrap_err();
    assert_eq!(error.index, Some(1));
    assert_eq!(error.error.path, "timeOrdinal");
    request["pulls"][1]["cardPoolType"] = json!(2);
    validate_pulls_json(&request.to_string()).unwrap();
    request["coverage"][0]["gapEndsAt"] = json!(1_i64 << 53);
    let error = validate_pulls_json(&request.to_string()).unwrap_err();
    assert_eq!(error.list, Some(PullsList::Coverage));
    assert_eq!(error.error.path, "gapEndsAt");
    request["pulls"][1]["pulledAt"] = json!(1);
    let error = validate_pulls_json(&request.to_string()).unwrap_err();
    assert_eq!(error.error.path, "pulledAt");
}

#[test]
fn malformed_change_keeps_its_index() {
    let input = r#"{"schemaVersion":1,"batchId":"b","patch":"p","changes":[
        {"op":"remove","kind":"resonator","id":"1"},
        {"op":"remove","kind":"resonator","id":"2","id":"3"}
    ]}"#;
    let error = validate_diff_json(input).unwrap_err();
    assert_eq!(error.index, Some(1));
    assert_eq!(error.error.path, "changes[1]");
}
