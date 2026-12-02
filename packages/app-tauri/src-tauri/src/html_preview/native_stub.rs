//! Platforms without the isolated renderer (todo #437). `html_preview_supported`
//! is false there, so the UI never calls these; if something does, nothing opens.

use std::sync::Arc;

use super::policy::{Observations, Placement};

const UNSUPPORTED: &str = "html previews are not supported on this platform";

pub type OnLoaded = Box<dyn Fn() + 'static>;

pub fn open(
    _window: &tauri::Window,
    _id: &str,
    _document: String,
    _placement: Option<Placement>,
    _observations: Arc<Observations>,
    _on_loaded: Option<OnLoaded>,
) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn place(_id: &str, _placement: Option<Placement>) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn close(_id: &str) -> Result<(), String> {
    Ok(())
}

pub fn close_all() {}

pub fn evaluate(
    _id: &str,
    _js: &str,
    _done: impl Fn(String) + Send + 'static,
) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}
