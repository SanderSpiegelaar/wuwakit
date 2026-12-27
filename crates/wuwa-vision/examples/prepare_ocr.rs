//! Prepare the CI model separately so download failures precede recognition tests.
#[cfg(not(target_arch = "wasm32"))]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    wuwakit_vision::model_store::ensure(
        std::path::Path::new(&std::env::var("OCR_MODEL")?),
        "https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx/resolve/3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b/inference.onnx",
        &std::env::var("OCR_SHA256")?,
    )?;
    Ok(())
}

#[cfg(target_arch = "wasm32")]
fn main() {}
