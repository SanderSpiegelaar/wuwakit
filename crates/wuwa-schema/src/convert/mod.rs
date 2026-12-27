//! Account converters produce observations for import::plan_import.
pub mod tacet_lab;
pub mod wuthering_tools;

use crate::{
    GameDataBundle, ValidationCode, ValidationError, WosDocument, bundle::entities::Entity,
    import::export_wos,
};
use serde::{
    Deserialize, Serialize,
    de::{self, DeserializeOwned, DeserializeSeed, Error},
};
use serde_json::{Map, Value};
use ts_rs::TS;

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct AccountExport {
    pub json: String,
    pub warnings: Vec<String>,
    pub unsupported_fields: Vec<String>,
}

type Checked<T> = Result<T, Vec<ValidationError>>;

fn error(
    code: ValidationCode,
    path: impl Into<String>,
    message: impl Into<String>,
) -> Vec<ValidationError> {
    vec![ValidationError {
        code,
        path: path.into(),
        message: message.into(),
    }]
}

fn english(entity: &Entity) -> Option<&str> {
    entity.names.get("en").map(String::as_str)
}

fn unique<T>(mut matches: impl Iterator<Item = T>) -> Option<T> {
    let first = matches.next()?;
    matches.next().is_none().then_some(first)
}

fn by_name<'a, I>(rows: impl Iterator<Item = (I, &'a Entity)>, label: &str) -> Option<I> {
    unique(rows.filter_map(|(id, e)| {
        english(e)
            .filter(|n| n.eq_ignore_ascii_case(label))
            .map(|_| id)
    }))
}

fn validate(doc: &WosDocument, bundle: &GameDataBundle) -> Checked<()> {
    export_wos(doc)?;
    if doc.patch != bundle.patch || doc.schema_version != bundle.required_wos_schema_version {
        return Err(error(
            ValidationCode::InvalidField,
            "patch",
            "Account and bundle must use the same patch and schema",
        ));
    }
    let mut errors = vec![];
    let mut collect = |name: &str, index: usize, result: Checked<()>| {
        if let Err(mut issues) = result {
            for issue in &mut issues {
                issue.path = format!("{name}[{index}].{}", issue.path);
            }
            errors.extend(issues);
        }
    };
    for (i, e) in doc.echoes.iter().enumerate() {
        collect("echoes", i, e.validate_against_patch(bundle));
    }
    for (i, w) in doc.weapons.iter().enumerate() {
        collect("weapons", i, w.validate_against_patch(bundle));
    }
    for (i, r) in doc.resonators.iter().enumerate() {
        collect("resonators", i, r.validate_against_patch(bundle));
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

// Bound both encoded bytes and allocations in each independently encoded document.
// Value's default reader would silently overwrite duplicate IDs and slot keys.
struct Reader<'a> {
    depth: u8,
    remaining: &'a mut usize,
}

impl<'de> DeserializeSeed<'de> for Reader<'_> {
    type Value = Value;
    fn deserialize<D: de::Deserializer<'de>>(self, d: D) -> Result<Value, D::Error> {
        if self.depth == 0 || *self.remaining == 0 {
            return Err(D::Error::custom("JSON nesting or node limit exceeded"));
        }
        *self.remaining -= 1;
        d.deserialize_any(self)
    }
}
impl Reader<'_> {
    fn child(&mut self) -> Reader<'_> {
        Reader {
            depth: self.depth - 1,
            remaining: self.remaining,
        }
    }
}
impl<'de> de::Visitor<'de> for Reader<'_> {
    type Value = Value;
    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("JSON value")
    }
    fn visit_unit<E>(self) -> Result<Value, E> {
        Ok(Value::Null)
    }
    fn visit_bool<E>(self, v: bool) -> Result<Value, E> {
        Ok(v.into())
    }
    fn visit_str<E>(self, v: &str) -> Result<Value, E> {
        Ok(v.into())
    }
    fn visit_u64<E>(self, v: u64) -> Result<Value, E> {
        Ok(v.into())
    }
    fn visit_i64<E>(self, v: i64) -> Result<Value, E> {
        Ok(v.into())
    }
    fn visit_f64<E>(self, v: f64) -> Result<Value, E> {
        Ok(v.into())
    }
    fn visit_seq<A: de::SeqAccess<'de>>(mut self, mut a: A) -> Result<Value, A::Error> {
        let mut out = vec![];
        while let Some(v) = a.next_element_seed(self.child())? {
            out.push(v)
        }
        Ok(Value::Array(out))
    }
    fn visit_map<A: de::MapAccess<'de>>(mut self, mut a: A) -> Result<Value, A::Error> {
        let mut out = Map::new();
        while let Some(k) = a.next_key::<String>()? {
            if out.contains_key(&k) {
                return Err(A::Error::custom(format!("duplicate key {k}")));
            }
            out.insert(k, a.next_value_seed(self.child())?);
        }
        Ok(Value::Object(out))
    }
}

fn parse(json: &str, path: &str) -> Checked<Value> {
    if json.len() > 8 * 1024 * 1024 {
        return Err(error(
            ValidationCode::InvalidJson,
            path,
            "Backup section exceeds 8 MiB",
        ));
    }
    let mut d = serde_json::Deserializer::from_str(json);
    let value = Reader {
        depth: 32,
        remaining: &mut 300_000,
    }
    .deserialize(&mut d);
    value
        .and_then(|v| d.end().map(|()| v))
        .map_err(|e| error(ValidationCode::InvalidJson, path, e.to_string()))
}

type Object = Map<String, Value>;
fn object<'a>(v: &'a mut Value, path: &str) -> Checked<&'a mut Object> {
    v.as_object_mut()
        .ok_or_else(|| error(ValidationCode::InvalidField, path, "Expected an object"))
}
fn take<T: DeserializeOwned>(o: &mut Object, key: &str, path: &str) -> Checked<T> {
    let v = o.remove(key).ok_or_else(|| {
        error(
            ValidationCode::MissingField,
            format!("{path}.{key}"),
            "Missing field",
        )
    })?;
    serde_json::from_value(v).map_err(|e| {
        error(
            ValidationCode::InvalidField,
            format!("{path}.{key}"),
            e.to_string(),
        )
    })
}
fn report(o: &Object, path: &str, loss: &mut Vec<String>) {
    loss.extend(o.keys().map(|k| format!("{path}.{k}")));
}

fn encode(doc: &Value, path: &str) -> Checked<String> {
    serde_json::to_string(doc).map_err(|e| error(ValidationCode::InvalidJson, path, e.to_string()))
}

fn display_roll(key: crate::StatKey, value: f64) -> crate::StatRoll {
    use crate::StatKey::{AtkFlat, DefFlat, HpFlat};
    let scale = if matches!(key, HpFlat | AtkFlat | DefFlat) {
        1.0
    } else {
        10.0
    };
    // The game cuts off further digits. The margin absorbs float noise such as 8.09999.
    crate::StatRoll {
        key,
        value: (value * scale + 0.002).floor() / scale,
    }
}
