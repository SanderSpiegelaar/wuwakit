#![cfg(not(target_arch = "wasm32"))]

use ort::{
    session::{Session, builder::AutoDevicePolicy},
    value::Tensor,
};
use sha2::{Digest, Sha256};
use std::fmt::Write;

#[test]
#[ignore = "CI supplies the pinned PaddleOCR model"]
fn reads_golden_percentage() -> Result<(), Box<dyn std::error::Error>> {
    let model = std::fs::read(std::env::var("OCR_MODEL")?)?;
    let mut hash = String::new();
    for byte in Sha256::digest(&model) {
        write!(hash, "{byte:02x}")?;
    }
    assert_eq!(
        hash,
        "b5f833dfc5d0eb71da397b4efa06ebeee9b431b690a47d6af40d77d8eabc557f"
    );

    let env = ort::init().build()?;
    let mut session = Session::builder(&env)?
        .with_auto_device(AutoDevicePolicy::PreferCPU)?
        .with_intra_threads(1)?
        .commit_from_memory(&model)?;

    // echo_ocr_digits_01, main stat, resized to planar BGR.
    let pixels = include_bytes!("ocr-30.bgr")
        .iter()
        .map(|&v| f32::from(v) / 127.5 - 1.0)
        .collect::<Vec<_>>();
    let input = Tensor::from_array(([1, 3, 48, 134], pixels))?;
    let output = session.run(ort::inputs![input])?;
    let (shape, scores) = output[0].try_extract_tensor::<f32>()?;
    assert_eq!(shape[2], 438);
    let mut ids = scores
        .as_chunks::<438>()
        .0
        .iter()
        .map(|step| {
            step.iter()
                .enumerate()
                .max_by(|a, b| a.1.total_cmp(b.1))
                .unwrap()
                .0
        })
        .collect::<Vec<_>>();
    ids.dedup();
    ids.retain(|&id| id != 0);
    // CTC classes for 30.0% in the pinned English dictionary.
    assert_eq!(ids, [4, 1, 76, 1, 67]);
    Ok(())
}
