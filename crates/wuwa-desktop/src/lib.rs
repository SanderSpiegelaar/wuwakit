pub mod config;
pub mod logging;
pub mod paths;
#[cfg(test)]
extern crate gpui_kit as gpui;
pub mod runtime;
pub mod window;

impl gpui_kit::Global for config::Config {}
impl gpui_kit::Global for paths::Paths {}
