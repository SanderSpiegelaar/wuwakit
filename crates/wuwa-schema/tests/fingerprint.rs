use serde_json::json;
use wuwakit_schema::{
    EchoItem, ValidationCode, fingerprint, validate_echo_json, validate_wos_json,
};

fn echoes() -> Vec<EchoItem> {
    serde_json::from_str(include_str!("golden/fingerprint/echoes.json")).unwrap()
}

#[test]
fn golden_fingerprints() {
    for echo in echoes() {
        assert_eq!(
            fingerprint(&echo).unwrap(),
            echo.fingerprint.as_ref().unwrap().as_str()
        );
        assert_eq!(
            validate_echo_json(&serde_json::to_string(&echo).unwrap()).unwrap(),
            echo
        );
    }
}

#[test]
fn state_excludes_identity_order_and_flags() {
    let mut echo = echoes().remove(0);
    let expected = echo.fingerprint.take();
    echo.instance_id = uuid::Uuid::nil();
    echo.substats.as_mut().unwrap().reverse();
    echo.equipped_by = Some(Some(123));
    echo.equipped_slot = Some(3);
    echo.locked = Some(true);
    echo.discarded = Some(false);
    assert_eq!(fingerprint(&echo), expected);
    assert!(validate_echo_json(&serde_json::to_string(&echo).unwrap()).is_ok());
}

#[test]
fn level_roll_and_sonata_change_state() {
    let echo = echoes().remove(0);
    let mut changed = echo.clone();
    changed.level = Some(11);
    assert_ne!(fingerprint(&changed).unwrap(), fingerprint(&echo).unwrap());
    changed = echo.clone();
    changed.substats.as_mut().unwrap()[1].value = 7.9;
    assert_ne!(fingerprint(&changed).unwrap(), fingerprint(&echo).unwrap());
    changed = echo.clone();
    changed.sonata_id = Some(13);
    assert_ne!(fingerprint(&changed).unwrap(), fingerprint(&echo).unwrap());

    let doc =
        json!({"schemaVersion":1,"patch":"1.0","echoes":[changed],"weapons":[],"resonators":[]});
    let errors = validate_wos_json(&doc.to_string()).unwrap_err();
    assert_eq!(errors[0].code, ValidationCode::InvalidFingerprint);
    assert_eq!(errors[0].path, "echoes[0].fingerprint");
}

#[test]
fn unknown_input_has_no_fingerprint() {
    for field in [
        "cost", "rarity", "sonataId", "level", "mainStat", "substats",
    ] {
        let mut value = json!(echoes()[1]);
        value.as_object_mut().unwrap().remove(field);
        let errors = validate_echo_json(&value.to_string()).unwrap_err();
        assert_eq!(errors[0].code, ValidationCode::InvalidFingerprint);
        value.as_object_mut().unwrap().remove("fingerprint");
        assert_eq!(
            fingerprint(&validate_echo_json(&value.to_string()).unwrap()),
            None
        );
    }
}

#[test]
fn displayed_tenths_tolerate_noise_only() {
    let mut echo = echoes().remove(0);
    echo.substats.as_mut().unwrap()[1].value = 8.600000001;
    assert_eq!(fingerprint(&echo), echo.fingerprint);
    assert!(validate_echo_json(&serde_json::to_string(&echo).unwrap()).is_ok());
    echo.fingerprint = None;
    echo.substats.as_mut().unwrap()[1].value = 8.65;
    echo.main_stat.as_mut().unwrap().value = 12.15;
    assert_eq!(fingerprint(&echo), None);
    let errors = validate_echo_json(&serde_json::to_string(&echo).unwrap()).unwrap_err();
    assert_eq!(errors.len(), 2);
    assert!(
        errors
            .iter()
            .all(|e| e.code == ValidationCode::InvalidStatValue)
    );
}
