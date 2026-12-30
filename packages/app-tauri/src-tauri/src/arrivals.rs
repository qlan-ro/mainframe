//! What the system hands the app for its page: a pressed banner, a selected text, a question before quitting.
//! It can come before the page is up, so it waits here until the page takes it, once.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex, MutexGuard, PoisonError};

use serde_json::Value;
use tauri::{AppHandle, Emitter};

static WAITING: LazyLock<Mutex<HashMap<String, Value>>> = LazyLock::new(Mutex::default);

fn waiting() -> MutexGuard<'static, HashMap<String, Value>> {
    WAITING.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn arrive(app: &AppHandle, kind: &'static str, value: Value) {
    waiting().insert(kind.to_owned(), value);
    if let Err(error) = app.emit("arrival", kind) {
        tracing::warn!(%error, kind, "could not announce an arrival");
    }
    crate::main_window::bring_forward(app);
}

/// The page has not taken it yet.
pub fn is_waiting(kind: &str) -> bool {
    waiting().contains_key(kind)
}

#[tauri::command]
pub fn take_arrival(kind: String) -> Option<Value> {
    waiting().remove(&kind)
}
