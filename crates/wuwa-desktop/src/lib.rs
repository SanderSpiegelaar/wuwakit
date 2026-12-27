pub mod config;
pub mod inventory;
pub mod logging;
#[cfg(windows)]
pub mod overlay;
pub mod patch_data;
pub mod paths;
#[cfg(test)]
extern crate gpui_kit as gpui;
pub mod runtime;
pub mod store;
pub mod sync;
pub mod window;

impl gpui_kit::Global for config::Config {}
impl gpui_kit::Global for paths::Paths {}
