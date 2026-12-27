use crate::wire::output;
use uuid::Uuid;
use wasm_bindgen::JsValue;
use wuwakit_schema::{
    ExportFormat, GameDataBundle, ImportFormat, ValidationError, WosDocument,
    convert::{AccountExport, tacet_lab, wuthering_tools},
    import::{ImportSource, export_wos, plan_import},
};

pub fn issues(errors: Vec<ValidationError>) -> JsValue {
    output(&errors).unwrap_or_else(|error| error)
}

pub fn import(
    format: &ImportFormat,
    json: &str,
    current: &WosDocument,
    bundle: &GameDataBundle,
) -> Result<JsValue, JsValue> {
    let source = match format {
        ImportFormat::Wos => ImportSource::Wos { json: json.into() },
        ImportFormat::WutheringTools => {
            wuthering_tools::import(json, bundle, Uuid::new_v4).map_err(issues)?
        }
        ImportFormat::TacetLab => tacet_lab::import(json, bundle, Uuid::new_v4).map_err(issues)?,
    };
    output(&plan_import(source, current, bundle))
}

pub fn export(
    format: &ExportFormat,
    current: &WosDocument,
    bundle: &GameDataBundle,
) -> Result<JsValue, JsValue> {
    let result = match format {
        ExportFormat::Wos {} => AccountExport {
            json: export_wos(current).map_err(issues)?,
            warnings: vec![],
            unsupported_fields: vec![],
        },
        ExportFormat::WutheringTools {} => {
            wuthering_tools::export(current, bundle).map_err(issues)?
        }
        ExportFormat::TacetLab {
            exported_at,
            timestamp_ms,
        } => tacet_lab::export(current, bundle, exported_at, *timestamp_ms, Uuid::new_v4)
            .map_err(issues)?,
    };
    output(&result)
}
