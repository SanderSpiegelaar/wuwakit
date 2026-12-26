use std::{fs, path::Path};

use serde_json::json;
use wuwakit_schema::{
    ValidationCode::*, validate_echo_json, validate_resonator_json, validate_weapon_json,
    validate_wos_json,
};

#[test]
fn golden_account_files() {
    for folder in ["valid", "invalid"] {
        let dir = Path::new("tests/golden/account").join(folder);
        let mut count = 0;
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if folder == "invalid" && path.extension().unwrap() == "code" {
                assert!(path.with_extension("json").is_file(), "{path:?}");
                continue;
            }
            assert_eq!(path.extension().unwrap(), "json", "{path:?}");
            count += 1;
            let json = fs::read_to_string(&path).unwrap();
            let result = validate_wos_json(&json);
            if folder == "valid" {
                let doc = result.unwrap_or_else(|errors| panic!("{path:?} {errors:?}"));
                assert_eq!(
                    serde_json::to_value(doc).unwrap(),
                    serde_json::from_str::<serde_json::Value>(&json).unwrap(),
                    "{path:?}"
                );
            } else {
                let expected = fs::read_to_string(path.with_extension("code")).unwrap();
                let errors = result.unwrap_err();
                assert_eq!(errors.len(), 1, "{path:?} {errors:?}");
                assert_eq!(json!(errors[0].code), expected.trim(), "{path:?}");
                assert!(!errors[0].path.is_empty() && !errors[0].message.is_empty());
            }
        }
        assert!(count > 0);
    }
}

#[test]
fn shape_and_rule_errors_keep_document_order() {
    let json = json!({
        "schemaVersion": 2, "patch": "3.1",
        "echoes": [{"instanceId": "bad", "cost": 2, "level": null,
            "substats": [{"key":"hp_pct","value":-1},{"key":"hp_pct","extra":0}],
            "equippedSlot": 2, "typo": false}],
        "weapons": [null],
        "resonators": [{"resonatorId":1,"resonanceChain":7,"forte":{"skill":null}}]
    });
    let errors = validate_wos_json(&json.to_string()).unwrap_err();
    assert_eq!(
        errors
            .iter()
            .map(|e| (e.code, e.path.as_str()))
            .collect::<Vec<_>>(),
        [
            (UnsupportedSchemaVersion, "schemaVersion"),
            (InvalidInstanceId, "echoes[0].instanceId"),
            (MissingField, "echoes[0].echoId"),
            (InvalidCost, "echoes[0].cost"),
            (InvalidField, "echoes[0].level"),
            (InvalidStatValue, "echoes[0].substats[0].value"),
            (DuplicateSubstat, "echoes[0].substats[1].key"),
            (MissingField, "echoes[0].substats[1].value"),
            (UnknownField, "echoes[0].substats[1].extra"),
            (SlotWithoutOwner, "echoes[0].equippedSlot"),
            (UnknownField, "echoes[0].typo"),
            (InvalidField, "weapons[0]"),
            (InvalidResonanceChain, "resonators[0].resonanceChain"),
            (InvalidField, "resonators[0].forte.skill"),
        ]
    );
}

#[test]
fn partial_echo_limits() {
    for (rarity, cap, slots) in [(2, 10, 0), (3, 15, 3), (4, 20, 4), (5, 25, 5)] {
        let mut echo = json!({"instanceId":"187ea752-63e5-4fad-9cbc-4c7fefccd491","echoId":1,"rarity":rarity,"level":cap});
        validate_echo_json(&echo.to_string()).unwrap();
        echo["level"] = json!(cap + 1);
        assert_eq!(
            validate_echo_json(&echo.to_string()).unwrap_err()[0].code,
            InvalidLevel
        );
        echo.as_object_mut().unwrap().remove("level");
        echo["substats"] = json!(
            [
                "hp_pct", "hp_flat", "atk_pct", "atk_flat", "def_pct", "def_flat"
            ]
            .iter()
            .take(slots + 1)
            .map(|key| json!({"key":key,"value":1}))
            .collect::<Vec<_>>()
        );
        assert_eq!(
            validate_echo_json(&echo.to_string()).unwrap_err()[0].code,
            TooManySubstats
        );
    }
}

#[test]
fn record_entry_points_preserve_json_semantics() {
    let weapon = validate_weapon_json(
        r#"{"instanceId":"187ea752-63e5-4fad-9cbc-4c7fefccd491","weaponId":1,"equippedBy":null}"#,
    )
    .unwrap();
    assert_eq!(weapon.equipped_by, Some(None));
    let errors = validate_resonator_json(r#"{"resonatorId":1,"forte":{"bonus":1}}"#).unwrap_err();
    assert_eq!(errors[0].path, "forte.bonus");
    assert_eq!(validate_echo_json("{").unwrap_err()[0].code, InvalidJson);
    assert!(validate_resonator_json(r#"{"resonatorId":1,"resonatorId":2}"#).is_err());
}
