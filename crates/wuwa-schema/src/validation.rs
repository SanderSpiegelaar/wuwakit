use std::collections::HashSet;

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Map, Value};
use ts_rs::TS;
use uuid::Uuid;

use crate::{EchoItem, ResonatorState, StatKey, WeaponItem};
use ValidationCode::*;

pub const WOS_SCHEMA_VERSION: u32 = 1;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct WosDocument {
    pub schema_version: u32,
    pub patch: String,
    pub echoes: Vec<EchoItem>,
    pub weapons: Vec<WeaponItem>,
    pub resonators: Vec<ResonatorState>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
pub enum ValidationCode {
    InvalidJson,
    MissingField,
    UnknownField,
    InvalidField,
    InvalidInstanceId,
    UnsupportedSchemaVersion,
    InvalidCost,
    InvalidRarity,
    InvalidLevel,
    TooManySubstats,
    DuplicateSubstat,
    MainOnlyStat,
    InvalidStatValue,
    InvalidFingerprint,
    InvalidSlot,
    SlotWithoutOwner,
    InvalidRank,
    InvalidResonanceChain,
    DuplicateInstanceId,
    DuplicateEchoSlot,
    DuplicateWeaponOwner,
    DuplicateResonator,
    UnknownPatchId,
    MissingPatchData,
    InvalidSonata,
    InvalidMainStat,
    InvalidAscension,
    WrongWeaponType,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ValidationError {
    pub code: ValidationCode,
    pub path: String,
    pub message: String,
}

pub(crate) fn invalid(
    path: impl Into<String>,
    message: impl Into<String>,
) -> ValidationError {
    ValidationError {
        code: InvalidField,
        path: path.into(),
        message: message.into(),
    }
}

/// Maximum level and substat slots of an Echo by rarity.
pub(crate) fn echo_limits(rarity: u8) -> Option<(u8, u8)> {
    match rarity {
        2 => Some((10, 0)),
        3 => Some((15, 3)),
        4 => Some((20, 4)),
        5 => Some((25, 5)),
        _ => None,
    }
}

type Validated<T> = Result<T, Vec<ValidationError>>;

pub fn validate_wos_json(json: &str) -> Validated<WosDocument> {
    validate(json, |root| {
        if root
            .required::<u32>("schemaVersion")
            .is_some_and(|v| v != WOS_SCHEMA_VERSION)
        {
            root.error(
                "schemaVersion",
                UnsupportedSchemaVersion,
                "Unsupported WOS schema version",
            );
        }
        root.required::<String>("patch");
        root.records("echoes", |item| item.echo());
        root.records("weapons", |item| item.weapon());
        root.records("resonators", |item| item.resonator());
    })
}

pub fn validate_echo_json(json: &str) -> Validated<EchoItem> {
    validate(json, |item| item.echo())
}

pub fn validate_weapon_json(json: &str) -> Validated<WeaponItem> {
    validate(json, |item| item.weapon())
}

pub fn validate_resonator_json(json: &str) -> Validated<ResonatorState> {
    validate(json, |item| item.resonator())
}

#[derive(Default)]
struct Account {
    errors: Vec<ValidationError>,
    ids: HashSet<Uuid>,
    slots: HashSet<(u32, u8)>,
    weapon_owners: HashSet<u32>,
    resonators: HashSet<u32>,
}

fn validate<T: DeserializeOwned>(json: &str, check: impl FnOnce(&mut Object)) -> Validated<T> {
    let root_error = |err: serde_json::Error| {
        vec![ValidationError {
            code: if err.is_data() {
                InvalidField
            } else {
                InvalidJson
            },
            path: "$".into(),
            message: err.to_string(),
        }]
    };
    let mut account = Account::default();
    let value = serde_json::from_str(json).map_err(root_error)?;
    account.object(String::new(), value, check);
    if !account.errors.is_empty() {
        return Err(account.errors);
    }
    // Decode the original text so duplicate JSON fields cannot disappear in a Value map.
    serde_json::from_str(json).map_err(root_error)
}

struct Object<'a> {
    path: String,
    fields: Map<String, Value>,
    account: &'a mut Account,
}

impl Account {
    fn object(&mut self, path: String, value: Value, check: impl FnOnce(&mut Object)) {
        let Value::Object(fields) = value else {
            self.errors.push(ValidationError {
                code: InvalidField,
                path: if path.is_empty() { "$".into() } else { path },
                message: "Expected an object".into(),
            });
            return;
        };
        let mut object = Object {
            path,
            fields,
            account: self,
        };
        check(&mut object);
        for key in std::mem::take(&mut object.fields).keys() {
            object.error(key, UnknownField, "Unknown field");
        }
    }
}

impl Object<'_> {
    fn path(&self, field: &str) -> String {
        if self.path.is_empty() {
            field.into()
        } else {
            format!("{}.{field}", self.path)
        }
    }

    fn error(&mut self, field: &str, code: ValidationCode, message: impl Into<String>) {
        self.account.errors.push(ValidationError {
            code,
            path: self.path(field),
            message: message.into(),
        });
    }

    // Consume each field independently. Unread keys are unknown, even on malformed records.
    fn optional<T: DeserializeOwned>(&mut self, key: &str) -> Option<T> {
        let value = self.fields.remove(key)?;
        serde_json::from_value(value)
            .map_err(|e| self.error(key, InvalidField, e.to_string()))
            .ok()
    }

    fn required<T: DeserializeOwned>(&mut self, key: &str) -> Option<T> {
        if !self.fields.contains_key(key) {
            self.error(key, MissingField, "Missing required field");
        }
        self.optional(key)
    }

    fn records(&mut self, key: &str, check: fn(&mut Object)) {
        if let Some(items) = self.required::<Vec<Value>>(key) {
            for (i, item) in items.into_iter().enumerate() {
                self.account.object(format!("{key}[{i}]"), item, check);
            }
        }
    }

    fn instance_id(&mut self) {
        let Some(raw) = self.required::<String>("instanceId") else {
            return;
        };
        match Uuid::parse_str(&raw) {
            Ok(id) if raw == id.to_string() => {
                if !self.account.ids.insert(id) {
                    self.error(
                        "instanceId",
                        DuplicateInstanceId,
                        "Instance ID already used",
                    );
                }
            }
            _ => self.error(
                "instanceId",
                InvalidInstanceId,
                "Expected a lowercase hyphenated UUID",
            ),
        }
    }

    fn echo(&mut self) {
        if self.fields.contains_key("fingerprint")
            && let Ok(echo) = serde_json::from_value::<EchoItem>(Value::Object(self.fields.clone()))
            && echo.fingerprint != crate::fingerprint(&echo)
        {
            self.error(
                "fingerprint",
                InvalidFingerprint,
                "Fingerprint requires a matching, complete Echo state",
            );
        }
        self.instance_id();
        self.required::<u32>("echoId");
        self.optional::<u16>("sonataId");
        self.optional::<String>("fingerprint");
        self.optional::<bool>("locked");
        self.optional::<bool>("discarded");
        if self
            .optional::<u8>("cost")
            .is_some_and(|c| !matches!(c, 1 | 3 | 4))
        {
            self.error("cost", InvalidCost, "Expected cost 1, 3 or 4");
        }
        let (cap, slots) =
            echo_limits(self.optional::<u8>("rarity").unwrap_or(5)).unwrap_or_else(|| {
                self.error("rarity", InvalidRarity, "Expected rarity 2 to 5");
                (25, 5)
            });
        let level = self.optional::<u8>("level");
        if level.is_some_and(|l| l > cap) {
            self.error("level", InvalidLevel, format!("Maximum level is {cap}"));
        }
        if let Some(main) = self.fields.remove("mainStat") {
            self.account
                .object(self.path("mainStat"), main, |stat| stat.roll(None));
        }
        if let Some(rolls) = self.optional::<Vec<Value>>("substats") {
            let opened = slots.min(level.unwrap_or(cap) / 5);
            if rolls.len() > usize::from(opened) {
                self.error(
                    "substats",
                    TooManySubstats,
                    format!("At most {opened} slots are open"),
                );
            }
            let mut keys = HashSet::new();
            for (i, roll) in rolls.into_iter().enumerate() {
                self.account
                    .object(self.path(&format!("substats[{i}]")), roll, |stat| {
                        stat.roll(Some(&mut keys))
                    });
            }
        }
        let owner = self.optional::<Option<u32>>("equippedBy").flatten();
        if let Some(slot) = self.optional::<u8>("equippedSlot") {
            if !(1..=5).contains(&slot) {
                self.error("equippedSlot", InvalidSlot, "Expected slot 1 to 5");
            }
            if let Some(owner) = owner {
                if !self.account.slots.insert((owner, slot)) {
                    self.error(
                        "equippedSlot",
                        DuplicateEchoSlot,
                        "Owner already has an Echo in this slot",
                    );
                }
            } else {
                self.error(
                    "equippedSlot",
                    SlotWithoutOwner,
                    "A slot requires a known owner",
                );
            }
        }
    }

    fn roll(&mut self, substats: Option<&mut HashSet<StatKey>>) {
        // Serde also reads {"crit_rate": null} as an enum. Accept only the string form.
        if self.fields.get("key").is_some_and(|key| !key.is_string()) {
            self.fields.remove("key");
            self.error("key", InvalidField, "Expected a stat name");
        } else if let (Some(key), Some(keys)) = (self.required::<StatKey>("key"), substats) {
            if !keys.insert(key) {
                self.error("key", DuplicateSubstat, "Duplicate substat type");
            }
            if key.is_main_only() {
                self.error("key", MainOnlyStat, "This stat is restricted to main stats");
            }
        }
        if self
            .required::<f64>("value")
            .is_some_and(|v| crate::fingerprint::tenths(v).is_none())
        {
            self.error(
                "value",
                InvalidStatValue,
                "Expected a positive value in whole tenths",
            );
        }
    }

    fn weapon(&mut self) {
        self.instance_id();
        self.required::<u32>("weaponId");
        self.optional::<u8>("level");
        self.optional::<u8>("ascension");
        if self
            .optional::<u8>("rank")
            .is_some_and(|r| !(1..=5).contains(&r))
        {
            self.error("rank", InvalidRank, "Expected rank 1 to 5");
        }
        if let Some(Some(owner)) = self.optional::<Option<u32>>("equippedBy")
            && !self.account.weapon_owners.insert(owner)
        {
            self.error(
                "equippedBy",
                DuplicateWeaponOwner,
                "Owner already has a weapon",
            );
        }
    }

    fn resonator(&mut self) {
        if let Some(id) = self.required::<u32>("resonatorId")
            && !self.account.resonators.insert(id)
        {
            self.error(
                "resonatorId",
                DuplicateResonator,
                "Resonator already listed",
            );
        }
        self.optional::<u8>("level");
        self.optional::<u8>("ascension");
        self.optional::<[bool; 2]>("inherentSkills");
        self.optional::<[bool; 8]>("minorNodes");
        if self.optional::<u8>("resonanceChain").is_some_and(|r| r > 6) {
            self.error(
                "resonanceChain",
                InvalidResonanceChain,
                "Expected Resonance Chain 0 to 6",
            );
        }
        if let Some(forte) = self.fields.remove("forte") {
            self.account.object(self.path("forte"), forte, |forte| {
                for key in ["normal", "skill", "circuit", "liberation", "intro"] {
                    forte.optional::<u8>(key);
                }
            });
        }
    }
}

// Typed records can also come directly from Rust, bypassing the WOS JSON entry point.
pub(crate) fn record_errors(
    record: &impl Serialize,
    kind: crate::SnapshotRecord,
) -> Vec<ValidationError> {
    let mut account = Account::default();
    match serde_json::to_value(record) {
        Ok(value) => account.object(String::new(), value, |item| match kind {
            crate::SnapshotRecord::Echo(_) => item.echo(),
            crate::SnapshotRecord::Weapon(_) => item.weapon(),
            crate::SnapshotRecord::Resonator(_) => item.resonator(),
        }),
        Err(error) => account.errors.push(ValidationError {
            code: InvalidField,
            path: "$".into(),
            message: error.to_string(),
        }),
    }
    account.errors
}
