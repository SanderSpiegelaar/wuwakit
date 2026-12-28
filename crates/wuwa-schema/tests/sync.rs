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
fn pulls_match_server_text_and_coverage_limits() {
    let raw: Value = serde_json::from_str(PULLS).unwrap();
    let mut request = raw.clone();
    request["pulls"] = json!([]);
    request["coverage"] = json!(vec![raw["coverage"][0].clone(); 257]);
    let error = validate_pulls_json(&request.to_string()).unwrap_err();
    assert_eq!((error.list, error.index), (None, None));
    assert_eq!(error.error.path, "coverage");
    for key in ["name", "rawServerTime", "serverRegion"] {
        for text in ["a".repeat(1025), "😀".repeat(513)] {
            let mut request = raw.clone();
            request["pulls"][0][key] = json!(text);
            let error = validate_pulls_json(&request.to_string()).unwrap_err();
            assert_eq!((error.list, error.index), (Some(PullsList::Pulls), Some(0)));
            assert_eq!(error.error.path, key);
            assert_eq!(error.error.code, ValidationCode::InvalidField);
        }
        let mut request = raw.clone();
        request["pulls"][0][key] = json!("a".repeat(1024));
        assert!(validate_pulls_json(&request.to_string()).is_ok());
    }
}

#[test]
fn diff_batch_id_is_bounded_in_utf8_bytes() {
    let request = |batch_id: String| {
        json!({"schemaVersion":1,"patch":"p","batchId":batch_id,"changes":[]}).to_string()
    };
    validate_diff_json(&request("é".repeat(512))).unwrap();
    let error = validate_diff_json(&request("é".repeat(513))).unwrap_err();
    assert_eq!(error.index, None);
    assert_eq!(error.error.code, ValidationCode::InvalidField);
    assert_eq!(error.error.path, "batchId");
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
    request["coverage"] = json!([]);
    request["pulls"][1]["pulledAt"] = json!(1);
    validate_pulls_json(&request.to_string()).unwrap();
    request["pulls"][1]["cardPoolType"] = json!(1);
    let error = validate_pulls_json(&request.to_string()).unwrap_err();
    assert_eq!(error.error.path, "pulledAt");
}

#[test]
fn pull_position_and_hash_identify_one_pull() {
    let raw: Value = serde_json::from_str(PULLS).unwrap();
    let mut request = raw.clone();
    request["pulls"][1]["timeOrdinal"] = json!(0);
    let error = validate_pulls_json(&request.to_string()).unwrap_err();
    assert_eq!(error.index, Some(1));
    assert_eq!(error.error.path, "timeOrdinal");
    let mut same_hash = raw.clone();
    same_hash["pulls"][1]["pullHash"] = raw["pulls"][0]["pullHash"].clone();
    let mut other_item = same_hash.clone();
    other_item["pulls"][1]["timeOrdinal"] = json!(0);
    other_item["pulls"][1]["resourceId"] = json!(456);
    for request in [same_hash, other_item] {
        let error = validate_pulls_json(&request.to_string()).unwrap_err();
        assert_eq!(error.index, Some(1));
        assert_eq!(error.error.path, "pullHash");
    }
    for hash in ["", "https://example.test/?player_id=1", &"A".repeat(64)] {
        let mut request = raw.clone();
        request["pulls"][0]["pullHash"] = json!(hash);
        let error = validate_pulls_json(&request.to_string()).unwrap_err();
        assert_eq!(error.error.path, "pullHash", "{hash}");
    }
}

#[test]
fn only_objects_with_string_enums_decode() {
    let raw: Value = serde_json::from_str(PULLS).unwrap();
    let mut map = raw.clone();
    map["coverage"][0]["lastImportOutcome"] = json!({"complete": null});
    let mut array = raw.clone();
    let pull = &raw["pulls"][0];
    array["pulls"][0] = json!([
        pull["pullHash"],
        1,
        123,
        "Example",
        4,
        "2025-01-01 08:00:00",
        0,
        "Asia",
        1_735_689_600_000_i64
    ]);
    let whole = json!([1, raw["pulls"], raw["coverage"]]);
    for request in [map, array, whole] {
        assert!(
            validate_pulls_json(&request.to_string()).is_err(),
            "{request}"
        );
    }
    let id = "10000000-0000-4000-8000-000000000001";
    let record = json!({"instanceId":id,"weaponId":3});
    for change in [
        json!(["remove", "weapon", id]),
        json!({"op":"remove","kind":{"weapon":null},"id":id}),
        json!({"op":"upsert","kind":1,"id":id,"record":record}),
    ] {
        let request = json!({"schemaVersion":1,"patch":"","batchId":"b","changes":[change]});
        let error = validate_diff_json(&request.to_string()).unwrap_err();
        assert_eq!(error.index, Some(0), "{request}");
    }
}

#[test]
fn newer_schema_is_reported_before_its_new_fields() {
    let mut diff =
        json!({"schemaVersion":2,"patch":"","batchId":"b","changes":[],"newField":1}).to_string();
    let error = validate_diff_json(&diff).unwrap_err();
    assert_eq!(error.error.code, ValidationCode::UnsupportedSchemaVersion);
    diff = diff.replace("\"changes\"", "\"pulls\"");
    let error = validate_pulls_json(&diff).unwrap_err();
    assert_eq!(error.error.code, ValidationCode::UnsupportedSchemaVersion);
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
