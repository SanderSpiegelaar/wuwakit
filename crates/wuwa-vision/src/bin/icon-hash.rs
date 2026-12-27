//! From scripts/ingest run `cargo run -q -p wuwakit-vision --bin icon-hash -- <icons>`.
//! stdout holds JSON. Asset keys are relative paths with '/' separators, including
//! extensions. stderr lists pairs within four bits for manual review.

#[path = "icon-hash/scanner.rs"]
mod scanner;

use serde_json::json;
use std::{env, error::Error, fs, path::Path};
use wuwakit_vision::hash::{HASH_ALGORITHM, HASH_VERSION, icon_hash};

fn collect(dir: &Path, prefix: &str, icons: &mut Vec<(String, u64)>) -> Result<(), Box<dyn Error>> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let kind = entry.file_type()?;
        let key = format!(
            "{prefix}{}",
            entry.file_name().to_str().ok_or("non-UTF-8 asset key")?
        );
        if kind.is_dir() {
            collect(&path, &format!("{key}/"), icons)?;
        } else if path
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("png") || ext.eq_ignore_ascii_case("webp"))
        {
            if !kind.is_file() {
                return Err(format!("{key} is not a regular file").into());
            }
            let image = image::open(path).map_err(|e| format!("{key}: {e}"))?;
            icons.push((key, icon_hash(&image.into_rgba8())));
        }
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = env::args_os().skip(1);
    let first = args.next();
    if first.as_deref() == Some("--scanner".as_ref()) {
        let (Some(dir), Some(url), None) = (args.next(), args.next(), args.next()) else {
            return Err(
                "usage: icon-hash --scanner <dist/version> <public prefix> < inference.onnx".into(),
            );
        };
        return scanner::build(Path::new(&dir), url.to_str().ok_or("invalid URL")?);
    }
    let (Some(dir), None) = (first, args.next()) else {
        return Err("usage: icon-hash <icons>".into());
    };
    let mut icons = Vec::new();
    collect(Path::new(&dir), "", &mut icons)?;
    if icons.is_empty() {
        return Err("no PNG or WebP icons found".into());
    }
    icons.sort_unstable();
    let mut hashes = Vec::new();
    for (i, (key, hash)) in icons.iter().enumerate() {
        for (other, previous) in &icons[..i] {
            let distance = (hash ^ previous).count_ones();
            if distance <= 4 {
                eprintln!("{other} and {key} differ by {distance} bits");
            }
        }
        hashes.push(json!({"assetKey": key, "hash": format!("{hash:016x}")}));
    }
    println!(
        "{}",
        json!({
            "hashAlgorithm": {"name": HASH_ALGORITHM, "version": HASH_VERSION},
            "iconHashes": hashes,
        })
    );
    Ok(())
}
