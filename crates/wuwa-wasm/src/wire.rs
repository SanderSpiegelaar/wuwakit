use serde::{Serialize, de::DeserializeOwned};
use serde_wasm_bindgen::Serializer;
use wasm_bindgen::prelude::*;
use wuwakit_formulas::scenario::ScoreError;
use wuwakit_schema::{
    UnknownField as SnapshotGap,
    ValidationCode::{self, *},
    ValidationError, WosDocument, validate_wos_json,
};

pub fn output(value: &impl Serialize) -> Result<JsValue, JsValue> {
    value
        .serialize(&Serializer::json_compatible())
        .map_err(|e| error(InvalidField, "result", e.to_string()))
}

pub fn validation(issue: ValidationError) -> JsValue {
    // ValidationError contains only strings and a unit enum.
    issue
        .serialize(&Serializer::json_compatible())
        .unwrap_or_else(Into::into)
}

pub fn error(code: ValidationCode, path: &str, message: impl Into<String>) -> JsValue {
    validation(ValidationError {
        code,
        path: path.into(),
        message: message.into(),
    })
}

pub fn score(e: ScoreError) -> JsValue {
    match e {
        ScoreError::Invalid(issue) => validation(issue),
        ScoreError::Unsupported(id) => error(
            UnknownPatchId,
            "resonatorId",
            format!("Unsupported Resonator {}", id.0),
        ),
        ScoreError::Hit(e) => error(InvalidField, "hit", format!("{e:?}")),
    }
}

pub fn decode<T: DeserializeOwned>(json: &str) -> Result<T, JsValue> {
    serde_json::from_str(json).map_err(|e| {
        let message = e.to_string();
        let field = message.starts_with("missing field")
            || message.starts_with("unknown field")
            || message.starts_with("duplicate field");
        let code = if !e.is_data() {
            InvalidJson
        } else if message.starts_with("missing field") {
            MissingField
        } else if message.starts_with("unknown field") {
            UnknownField
        } else {
            InvalidField
        };
        let path = if field {
            message.split('`').nth(1).unwrap_or("$")
        } else {
            "$"
        };
        error(code, path, &message)
    })
}

pub fn snapshot_error(issues: Vec<SnapshotGap>) -> JsValue {
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct SnapshotError<'a> {
        code: ValidationCode,
        path: &'a str,
        message: &'static str,
        unknown_fields: &'a [SnapshotGap],
    }
    let Some(first) = issues.first() else {
        return error(InvalidField, "$", "Invalid snapshot");
    };
    let issue = SnapshotError {
        code: first.code,
        path: &first.path,
        message: "Incomplete account snapshot",
        unknown_fields: &issues,
    };
    output(&issue).unwrap_or_else(|error| error)
}

pub fn account(json: &str) -> Result<WosDocument, JsValue> {
    validate_wos_json(json).map_err(|issues| {
        issues
            .into_iter()
            .next()
            .map(validation)
            .unwrap_or_else(|| error(InvalidField, "$", "Invalid account"))
    })
}

#[wasm_bindgen(js_name = validateWos)]
pub fn validate_wos(json: &str) -> Result<JsValue, JsValue> {
    output(&account(json)?)
}

#[cfg(feature = "parity")]
#[wasm_bindgen]
pub fn validate_diagnostic(json: &str) -> Result<(), JsValue> {
    wuwakit_schema::validate_diagnostic_json(json)
        .map(drop)
        .map_err(validation)
}
