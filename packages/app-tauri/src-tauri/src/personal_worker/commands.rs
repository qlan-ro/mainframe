//! Renderer contract. Every command is an explicit user action; nothing here
//! runs on launch, and a dropped forward is reported, not silently redone.
//!
//! - `personal_worker_check_server({ target, label?, projectWorker? })`
//!   → `{ workerId, label, installed }`; `projectWorker` is the public ID of a
//!   project worker, 32 hex characters chosen by the client
//! - `personal_worker_install({ workerId })` → `null`
//! - `personal_worker_start({ workerId, cloudUrl? })` → `{ workerId, label, baseUrl, afterReboot, pairingCode }`;
//!   `afterReboot` is `automatic`, `needs-linger` or `unsupported`; `cloudUrl` is remembered
//!   and used whenever the worker is started, but one that already runs keeps its own
//! - `personal_worker_start_workspace({ workerId, workspace? })` → `{ gatewayPort, afterReboot }`;
//!   `workspace` is `{ projectId, workerId, workspaceId, cloudUrl }` from Cloud and
//!   is remembered, so a later start needs only `workerId`
//! - `personal_worker_reconnect({ workerId, cloudUrl? })` → `{ workerId, label, baseUrl, afterReboot }`
//! - `personal_worker_disconnect({ workerId })` → `null`
//! - `personal_worker_stop({ workerId })` → `null`; ends either kind of worker on
//!   its server and removes its restart units and keys, but not its data
//! - `personal_worker_list()` → `[{ workerId, label, target, version, baseUrl, cloudWorkerId? }]`
//!   (`baseUrl` is null while disconnected)
//! - `personal_worker_providers({ workerId })` → `[{ provider, installed, version, account }]`
//!   (`provider` is `claude` or `codex`; `account` is `signed-in`, `signed-out` or `unknown`)
//! - `personal_worker_install_provider({ workerId, provider })` → one provider status
//! - `personal_worker_sign_in({ id, workerId, provider, cols, rows, onData, onExit })`
//!   → `null`; opens terminal `id` running only that CLI's sign-in over ssh, then
//!   `terminal_write`, `terminal_resize` and `terminal_kill` drive it
//! - errors reject with `{ code, message }`
//! - event `personal-worker:disconnected` with `{ workerId }` when a forward drops

use std::sync::Arc;

use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, State};

use super::error::WorkerError;
use super::ports::SystemPorts;
use super::providers::{Provider, ProviderStatus};
use super::service::{Checked, Connection, Service, Started, WorkerSummary};
use super::service_workspace::WorkspaceStarted;
use super::site::Workspace;
use super::ssh::SSH_PROGRAM;
use super::store::Store;
use crate::terminal::{ExitEvent, TerminalManager};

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
pub async fn personal_worker_check_server(
    workers: State<'_, PersonalWorkers>,
    target: String,
    label: Option<String>,
    project_worker: Option<String>,
) -> Result<Checked, WorkerError> {
    workers
        .check_server(&target, label.as_deref(), project_worker.as_deref())
        .await
}

#[tauri::command]
pub async fn personal_worker_install(
    workers: State<'_, PersonalWorkers>,
    worker_id: String,
) -> Result<(), WorkerError> {
    workers.install(&worker_id).await
}

#[tauri::command]
pub async fn personal_worker_start(
    workers: State<'_, PersonalWorkers>,
    worker_id: String,
    cloud_url: Option<String>,
) -> Result<Started, WorkerError> {
    workers.start(&worker_id, cloud_url.as_deref()).await
}

#[tauri::command]
pub async fn personal_worker_start_workspace(
    workers: State<'_, PersonalWorkers>,
    worker_id: String,
    workspace: Option<Workspace>,
) -> Result<WorkspaceStarted, WorkerError> {
    workers.start_workspace(&worker_id, workspace).await
}

#[tauri::command]
pub async fn personal_worker_reconnect(
    workers: State<'_, PersonalWorkers>,
    worker_id: String,
    cloud_url: Option<String>,
) -> Result<Connection, WorkerError> {
    workers.reconnect(&worker_id, cloud_url.as_deref()).await
}

#[tauri::command]
pub async fn personal_worker_disconnect(
    workers: State<'_, PersonalWorkers>,
    worker_id: String,
) -> Result<(), WorkerError> {
    workers.disconnect(&worker_id).await
}

#[tauri::command]
pub async fn personal_worker_stop(
    workers: State<'_, PersonalWorkers>,
    worker_id: String,
) -> Result<(), WorkerError> {
    workers.stop(&worker_id).await
}

#[tauri::command]
pub fn personal_worker_list(
    workers: State<'_, PersonalWorkers>,
) -> Result<Vec<WorkerSummary>, WorkerError> {
    workers.list()
}

#[tauri::command]
pub async fn personal_worker_providers(
    workers: State<'_, PersonalWorkers>,
    worker_id: String,
) -> Result<Vec<ProviderStatus>, WorkerError> {
    workers.providers(&worker_id).await
}

#[tauri::command]
pub async fn personal_worker_install_provider(
    workers: State<'_, PersonalWorkers>,
    worker_id: String,
    provider: Provider,
) -> Result<ProviderStatus, WorkerError> {
    workers.install_provider(&worker_id, provider).await
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn personal_worker_sign_in(
    workers: State<'_, PersonalWorkers>,
    terminals: State<'_, TerminalManager>,
    id: String,
    worker_id: String,
    provider: Provider,
    cols: u16,
    rows: u16,
    on_data: Channel,
    on_exit: Channel<ExitEvent>,
) -> Result<(), WorkerError> {
    let mut argv = vec![SSH_PROGRAM.to_string()];
    argv.extend(workers.sign_in_args(&worker_id, provider)?);
    terminals
        .spawn_program(
            &id,
            &argv,
            cols,
            rows,
            move |bytes| {
                let _ = on_data.send(InvokeResponseBody::Raw(bytes));
            },
            move |code| {
                let _ = on_exit.send(ExitEvent { code });
            },
        )
        .map_err(|_| WorkerError::SignInUnavailable)
}
