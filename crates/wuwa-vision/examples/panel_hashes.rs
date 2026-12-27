//! Generate the optional DATA-16 templates from a local DATA-15 directory.
use serde_json::Value;
use std::{fs, path::PathBuf};
use wuwakit_schema::manifest::EntityKind;
use wuwakit_vision::manifest::Template;
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = PathBuf::from(
        std::env::args_os()
            .nth(1)
            .ok_or("expected DATA-15 directory")?,
    );
    let report: Value = serde_json::from_slice(&fs::read(dir.join("report.json"))?)?;
    let bundle: Value = serde_json::from_slice(&fs::read(dir.join("game-data.json"))?)?;
    let mut rows = vec![];
    for owner in report["icons"].as_array().ok_or("missing icons")? {
        let slug = owner["id"]
            .as_str()
            .ok_or("missing owner")?
            .split('/')
            .next()
            .unwrap();
        for asset in owner["assets"].as_array().ok_or("missing assets")? {
            let (kind, table) = match asset["field"].as_str() {
                Some("IconBig") if slug.starts_with("echo-") => (EntityKind::Echo, "echoes"),
                Some("FetterElementPath") => (EntityKind::Sonata, "sonatas"),
                Some("RoleHeadIcon") => (EntityKind::Resonator, "resonators"),
                _ => continue,
            };
            let entity = bundle["entities"][table]
                .as_array()
                .ok_or("missing entities")?
                .iter()
                .find(|e| e["entity"]["slug"] == slug)
                .ok_or("unknown owner")?;
            let id = u32::try_from(entity["id"].as_u64().ok_or("invalid ID")?)?;
            let icon = image::open(dir.join(asset["key"].as_str().ok_or("missing asset key")?))?;
            rows.push(Template::new(kind, id, &icon.into_rgba8())?);
        }
    }
    println!("{}", serde_json::to_string(&rows)?);
    Ok(())
}
