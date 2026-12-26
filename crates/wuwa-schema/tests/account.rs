use serde::{Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use wuwakit_schema::{EchoItem, MaterialBalance, ResonatorState, WeaponItem};

const ID: &str = "a61bf8a1-9ea1-4f34-96a8-07e6a8b9466f";

fn round_trip<T: DeserializeOwned + Serialize>(json: Value) -> T {
    let record: T = serde_json::from_value(json.clone()).unwrap();
    assert_eq!(serde_json::to_value(&record).unwrap(), json);
    record
}

#[test]
fn absent_field_stays_absent() {
    let echo = round_trip::<EchoItem>(json!({"instanceId": ID, "echoId": 1}));
    assert_eq!(echo.equipped_by, None);
    round_trip::<WeaponItem>(json!({"instanceId": ID, "weaponId": 2}));
    round_trip::<ResonatorState>(json!({"resonatorId": 3}));
    round_trip::<ResonatorState>(json!({"resonatorId": 3, "forte": {"skill": 1}}));
    round_trip::<MaterialBalance>(json!({"itemId": 4, "quantity": 0}));
}

#[test]
fn null_owner_means_unequipped() {
    let echo = round_trip::<EchoItem>(json!({"instanceId": ID, "echoId": 1, "equippedBy": null}));
    assert_eq!(echo.equipped_by, Some(None));
    let weapon =
        round_trip::<WeaponItem>(json!({"instanceId": ID, "weaponId": 2, "equippedBy": null}));
    assert_eq!(weapon.equipped_by, Some(None));
    let owned = round_trip::<WeaponItem>(json!({"instanceId": ID, "weaponId": 2, "equippedBy": 3}));
    assert_eq!(owned.equipped_by, Some(Some(3)));
}

#[test]
fn empty_substats_means_none() {
    let echo = round_trip::<EchoItem>(json!({"instanceId": ID, "echoId": 1, "substats": []}));
    assert_eq!(echo.substats, Some(vec![]));
}

#[test]
fn null_level_is_rejected() {
    assert!(
        serde_json::from_value::<EchoItem>(json!({"instanceId": ID, "echoId": 1, "level": null}))
            .is_err()
    );
    assert!(
        serde_json::from_value::<ResonatorState>(
            json!({"resonatorId": 3, "forte": {"skill": null}})
        )
        .is_err()
    );
}

#[test]
fn instance_id_requires_canonical_uuid() {
    for id in [
        ID.to_uppercase(),
        ID.replace('-', ""),
        format!("{{{ID}}}"),
        "invalid".into(),
    ] {
        assert!(
            serde_json::from_value::<EchoItem>(json!({"instanceId": id, "echoId": 1})).is_err()
        );
        assert!(
            serde_json::from_value::<WeaponItem>(json!({"instanceId": id, "weaponId": 2})).is_err()
        );
    }
}
