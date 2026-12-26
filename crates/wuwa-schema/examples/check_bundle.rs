use std::io;

fn main() -> Result<(), String> {
    let json = io::read_to_string(io::stdin()).map_err(|e| e.to_string())?;
    check(&json)
}

fn check(json: &str) -> Result<(), String> {
    wuwakit_schema::parse_bundle(json)
        .map(|_| ())
        .map_err(|error| format!("{error:?}"))
}

#[test]
fn golden_bundles() {
    let directory =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/golden/bundle");
    for entry in std::fs::read_dir(directory).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_some_and(|ext| ext == "json") {
            let json = std::fs::read_to_string(&path).unwrap();
            assert_eq!(
                check(&json).is_ok(),
                path.ends_with("valid.json"),
                "{}",
                path.display()
            );
        }
    }
}

#[test]
fn loads_bundle_file() {
    let path = std::env::var_os("GAME_DATA_BUNDLE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| "../../tests/golden/bundle/valid.json".into());
    check(&std::fs::read_to_string(path).unwrap()).unwrap();
}
