//! Browser bindings for the solver, validation, and converters.

use wasm_bindgen::prelude::wasm_bindgen;

/// Proves that the browser worker can call Rust. Replace with the first solver binding.
#[wasm_bindgen]
pub fn add(a: u32, b: u32) -> u32 {
    a + b
}

mod session;
mod wire;

pub use session::Session;
pub use wire::validate_wos;

#[cfg(feature = "parity")]
pub use session::parity;
