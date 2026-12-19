//! Renderer contract. Every command is an explicit user action; nothing here
//! runs on launch, and a dropped forward is reported, not silently redone.
//!
//! - `personal_worker_setup({ target, label? })` → `{ workerId, label, baseUrl, pairingCode }`
//! - `personal_worker_reconnect({ workerId })` → `{ workerId, label, baseUrl }`
//! - `personal_worker_disconnect({ workerId })` → `null`
//! - `personal_worker_list()` → `[{ workerId, label, target, version, baseUrl }]`
//!   (`baseUrl` is null while disconnected)
//! - errors reject with `{ code, message }`
//! - event `personal-worker:disconnected` with `{ workerId }` when a forward drops

use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use super::error::WorkerError;
use super::ports::SystemPorts;
use super::service::{Connection, Service, Setup, WorkerSummary};
use super::store::Store;

pub type PersonalWorkers = Service<SystemPorts>;

pub const DISCONNECTED_EVENT: &str = "personal-worker:disconnected";

pub fn init(app: &AppHandle) -> PersonalWorkers {
    let store_path = crate::commands::daemons::resolve_registry_path(None)
        .with_file_name("personal-workers.json");
    let version = app.package_info().version.to_string();
    let emitter = app.clone();
    let on_exit = Arc::new(move |worker_id: &str| {
        let payload = serde_json::json!({ "workerId": worker_id });
        if let Err(error) = emitter.emit(DISCONNECTED_EVENT, payload) {
            tracing::warn!(%error, "could not report a dropped personal worker forward");
        }
    });
    Service::new(
        SystemPorts,
        Store::new(store_path),
        version,
        std::env::temp_dir(),
        on_exit,
    )
}

#[tauri::command]
pub async fn personal_worker_setup(
    workers: State<'_, PersonalWorkers>,
    target: String,
    label: Option<String>,
) -> Result<Setup, WorkerError> {
    workers.setup(&target, label.as_deref()).await
}

#[tauri::command]
pub async fn personal_worker_reconnect(
    workers: State<'_, PersonalWorkers>,
    worker_id: String,
) -> Result<Connection, WorkerError> {
    workers.reconnect(&worker_id).await
}

#[tauri::command]
pub async fn personal_worker_disconnect(
    workers: State<'_, PersonalWorkers>,
    worker_id: String,
) -> Result<(), WorkerError> {
    workers.disconnect(&worker_id).await
}

#[tauri::command]
pub fn personal_worker_list(
    workers: State<'_, PersonalWorkers>,
) -> Result<Vec<WorkerSummary>, WorkerError> {
    workers.list()
}
