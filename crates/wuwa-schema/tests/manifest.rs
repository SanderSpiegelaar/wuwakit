use serde_json::{Value, json};
use wuwakit_schema::{GameDataBundle, ValidationCode, parse_bundle, parse_manifest};

const VALID: &str = include_str!("../../../tests/golden/manifest/valid.json");

fn bundle() -> GameDataBundle {
    parse_bundle(include_str!("../../../tests/golden/bundle/valid.json")).unwrap()
}

#[test]
fn manifest_round_trips_two_icons_for_one_echo() {
    let manifest = parse_manifest(VALID, &bundle()).unwrap();
    let icons = &manifest.icon_hashes;
    assert_eq!(icons[0].base_id, icons[1].base_id);
    assert_ne!(icons[0].hash, icons[1].hash);
    assert_eq!(
        serde_json::to_value(manifest).unwrap(),
        serde_json::from_str::<Value>(VALID).unwrap()
    );
}

#[test]
fn manifest_rejects_unknown_hash_algorithm() {
    let bundle = bundle();
    for raw in [
        include_str!("../../../tests/golden/manifest/unknown-hash-algorithm.json"),
        &VALID.replace("dct", "unknown"),
    ] {
        let error = parse_manifest(raw, &bundle).unwrap_err();
        assert_eq!(error.path, "hashAlgorithm");
        assert_eq!(error.code, ValidationCode::InvalidField);
    }
}

#[test]
fn manifest_rejects_missing_entity() {
    // ID 2 exists only as a weapon.
    let raw = include_str!("../../../tests/golden/manifest/missing-entity.json");
    let error = parse_manifest(raw, &bundle()).unwrap_err();
    assert_eq!(error.code, ValidationCode::UnknownPatchId);
    assert_eq!(error.path, "iconHashes[0].baseId");
}

#[test]
fn manifest_checks_assets_and_patch_data() {
    let bundle = bundle();
    let mut valid: Value = serde_json::from_str(VALID).unwrap();
    valid.as_object_mut().unwrap().remove("templateBundle");
    assert!(
        parse_manifest(&valid.to_string(), &bundle)
            .unwrap()
            .template_bundle
            .is_none()
    );
    for (pointer, value, path) in [
        (
            "/templateBundle/sha256",
            json!("a".repeat(63)),
            "templateBundle.sha256",
        ),
        (
            "/models/0/sha256",
            json!("z".repeat(64)),
            "models[0].sha256",
        ),
        (
            "/models",
            json!([valid["models"][0], valid["models"][0]]),
            "models[1].name",
        ),
        ("/models/0/url", json!(" "), "models[0].url"),
        ("/models/0/version", json!(""), "models[0].version"),
        ("/gameVersion", json!("other"), "gameVersion"),
        ("/legalRolls/substats", json!([]), "legalRolls"),
    ] {
        let mut bad: Value = serde_json::from_str(VALID).unwrap();
        *bad.pointer_mut(pointer).unwrap() = value;
        assert_eq!(
            parse_manifest(&bad.to_string(), &bundle).unwrap_err().path,
            path
        );
    }
    valid["iconHashes"][0]["unexpected"] = json!(true);
    assert_eq!(
        parse_manifest(&valid.to_string(), &bundle)
            .unwrap_err()
            .code,
        ValidationCode::InvalidJson
    );
}

#[test]
fn manifest_requires_sixteen_hex_digits_per_icon() {
    let mut manifest: Value = serde_json::from_str(VALID).unwrap();
    for hash in [
        "a",
        "1234567890abcdef0",
        "0123456789abcdeg",
        "+123456789abcdef",
    ] {
        manifest["iconHashes"][0]["hash"] = json!(hash);
        assert_eq!(
            parse_manifest(&manifest.to_string(), &bundle())
                .unwrap_err()
                .path,
            "iconHashes[0].hash"
        );
    }
}
