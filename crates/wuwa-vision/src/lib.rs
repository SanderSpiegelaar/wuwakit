//! Read-only frame capture, normalization, and recognition.
pub mod anchors;
pub mod capture;
pub mod frame;
pub mod hash;
pub mod icons;
pub mod manifest;
pub mod screen;

#[cfg(not(target_arch = "wasm32"))]
pub mod model_store;
#[cfg(not(target_arch = "wasm32"))]
pub mod ocr;

#[cfg(not(target_arch = "wasm32"))]
pub mod scanner;
#[cfg(not(target_arch = "wasm32"))]
pub mod screens;
#[cfg(not(target_arch = "wasm32"))]
mod validate;
