use image::{Rgba, RgbaImage};
use std::{
    fs,
    path::Path,
    process::{Command, Output},
};

fn run(dir: &Path) -> Output {
    Command::new(env!("CARGO_BIN_EXE_icon-hash"))
        .arg(dir)
        .output()
        .unwrap()
}

#[test]
fn dct_v1_json_bytes_and_collision_report() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let icon = RgbaImage::from_fn(53, 41, |x, y| {
        let alpha = if x.abs_diff(17).pow(2) + y.abs_diff(26).pow(2) < 169 {
            255
        } else if x > y {
            85
        } else {
            0
        };
        Rgba([x as u8 * 4, y as u8 * 6, 90, alpha])
    });
    icon.save(root.join("z.png")).unwrap();
    fs::create_dir(root.join("echo")).unwrap();
    icon.save(root.join("echo/1.webp")).unwrap();
    let output = run(root);
    assert!(
        output.status.success(),
        "{:?}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(
        String::from_utf8(output.stdout).unwrap(),
        concat!(
            r#"{"hashAlgorithm":{"name":"dct","version":1},"iconHashes":["#,
            r#"{"assetKey":"echo/1.webp","hash":"c43b37d827c43bc4"},"#,
            r#"{"assetKey":"z.png","hash":"c43b37d827c43bc4"}]}"#,
            "\n"
        )
    );
    assert_eq!(output.stderr, b"echo/1.webp and z.png differ by 0 bits\n");
}

#[test]
fn corrupt_icon_fails_without_partial_json() {
    let dir = tempfile::tempdir().unwrap();
    RgbaImage::new(1, 1).save(dir.path().join("a.png")).unwrap();
    fs::write(dir.path().join("bad.webp"), b"broken").unwrap();
    let output = run(dir.path());
    assert!(!output.status.success());
    assert!(output.stdout.is_empty());
    assert!(String::from_utf8_lossy(&output.stderr).contains("bad.webp"));
}

#[test]
fn scanner_rejects_wrong_model_before_emitting_assets() {
    let output = Command::new(env!("CARGO_BIN_EXE_icon-hash"))
        .args(["--scanner", ".", "https://example.org/"])
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(output.stdout.is_empty());
    assert!(String::from_utf8_lossy(&output.stderr).contains("OCR model SHA-256 mismatch"));
}
