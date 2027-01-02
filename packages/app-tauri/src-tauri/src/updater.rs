//! Stage an update once and restart only after checking local work.

pub mod channel;
pub mod error_classifier;
mod restart_work;
mod stall;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::{Update, Updater, UpdaterExt};

static STAGED: tokio::sync::Mutex<Option<String>> = tokio::sync::Mutex::const_new(None);

use channel::UpdateChannel;
use error_classifier::{classify, UpdateErrorKind, CHECK_TIMED_OUT};

/// Resolve the updater for the current channel setting. Stable keeps using
/// the static endpoint from `tauri.conf.json`; prerelease looks up the
/// newest published GitHub release's `latest.json` asset and falls back to
/// the stable endpoint if that lookup fails for any reason (never hard-fails
/// the check).
async fn resolve_updater(app: &AppHandle) -> Result<Updater, String> {
    let daemon_port = crate::daemon_port();
    let update_channel = tokio::task::spawn_blocking(move || channel::resolve_channel(daemon_port))
        .await
        .map_err(|e| e.to_string())?;

    if update_channel == UpdateChannel::Prerelease {
        let endpoint = tokio::task::spawn_blocking(channel::resolve_prerelease_endpoint)
            .await
            .map_err(|e| e.to_string())?;
        if let Some(url) = endpoint {
            return app
                .updater_builder()
                .endpoints(vec![url])
                .map_err(|e| e.to_string())?
                .build()
                .map_err(|e| e.to_string());
        }
    }
    app.updater().map_err(|e| e.to_string())
}

/// Contract-shaped status (serde tagged on `state`) — mirrors
/// `UpdateStatusSchema` in `@qlan-ro/mainframe-types`. Plan 3, decision 1.
/// The JS bridge (`lib/host/tauri/bridge.ts`) listens on the `update:status` event
/// and `invoke`s the three commands below; tag/variant names MUST stay in sync.
#[derive(Serialize, Clone, Debug)]
#[serde(tag = "state", rename_all = "kebab-case")]
pub enum UpdateStatus {
    Checking,
    Available { version: String },
    NotAvailable,
    Downloading { percent: f64 },
    Downloaded { version: String },
    Error { message: String },
}

fn emit_status(app: &AppHandle, status: UpdateStatus) {
    if let Err(e) = app.emit("update:status", &status) {
        tracing::warn!(err = %e, "failed to emit update:status");
    }
}

/// Check for an update. Returns the resulting status and also emits it on
/// the `update:status` event channel. Transient network errors are suppressed
/// (returns `NotAvailable`) to match `auto-updater.ts` behavior.
///
/// Bridge: `invoke('updater_check')` in `lib/host/tauri/bridge.ts`.
#[tauri::command]
pub async fn updater_check(app: AppHandle) -> Result<UpdateStatus, String> {
    let staged = STAGED.lock().await;
    if let Some(version) = staged.as_ref() {
        let status = UpdateStatus::Downloaded {
            version: version.clone(),
        };
        emit_status(&app, status.clone());
        return Ok(status);
    }
    emit_status(&app, UpdateStatus::Checking);
    let updater = resolve_updater(&app).await?;
    match find(&updater).await {
        Ok(Some(update)) => {
            let status = UpdateStatus::Available {
                version: update.version.clone(),
            };
            emit_status(&app, status.clone());
            Ok(status)
        }
        Ok(None) => {
            let status = UpdateStatus::NotAvailable;
            emit_status(&app, status.clone());
            Ok(status)
        }
        Err(message) => {
            // Suppress transient errors from the UI (parity with auto-updater.ts).
            if classify(&message) == UpdateErrorKind::Transient {
                tracing::warn!(err = %message, "transient update check error (suppressed)");
                let status = UpdateStatus::NotAvailable;
                emit_status(&app, status.clone());
                return Ok(status);
            }
            let status = UpdateStatus::Error {
                message: message.clone(),
            };
            emit_status(&app, status.clone());
            Err(message)
        }
    }
}

#[tauri::command]
pub async fn updater_download(app: AppHandle) -> Result<(), String> {
    let mut staged = STAGED.lock().await;
    if staged.is_some() {
        return Ok(());
    }
    let updater = resolve_updater(&app).await?;
    let Some(update) = find(&updater).await? else {
        return Err("no update available to download".to_string());
    };
    let version = update.version.clone();
    let bytes = fetch(&app, &update).await?;
    update.install(bytes).map_err(|e| e.to_string())?;
    *staged = Some(version.clone());
    emit_status(&app, UpdateStatus::Downloaded { version });
    Ok(())
}

/// Asks for the newest version. A connection that hangs is an error, so it can't keep `STAGED` locked.
async fn find(updater: &Updater) -> Result<Option<Update>, String> {
    match tokio::time::timeout(stall::LIMIT, updater.check()).await {
        Ok(found) => found.map_err(|e| e.to_string()),
        Err(_) => Err(CHECK_TIMED_OUT.into()),
    }
}

async fn fetch(app: &AppHandle, update: &Update) -> Result<Vec<u8>, String> {
    let (progress, seen) = tokio::sync::watch::channel(0u64);
    let app = app.clone();
    let on_chunk = move |chunk_len: usize, total: Option<u64>| {
        progress.send_modify(|received| *received += chunk_len as u64);
        if let Some(total) = total {
            let percent = (*progress.borrow() as f64 / total as f64) * 100.0;
            emit_status(&app, UpdateStatus::Downloading { percent });
        }
    };
    let download = std::pin::pin!(update.download(on_chunk, || {}));
    stall::unless_stalled(download, seen, stall::LIMIT)
        .await
        .ok_or("the update download stopped making progress")?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn updater_live_work() -> Result<usize, String> {
    restart_work::count().await
}

/// Restarts only while the daemon agrees that `expected` pieces of work are running and refuses any more.
#[tauri::command]
pub async fn updater_install(app: AppHandle, expected: usize) -> Result<(), String> {
    if STAGED.lock().await.is_none() {
        return Err("No update is ready".into());
    }
    restart_work::hold(expected).await?;
    crate::quit::restart(&app);
    Ok(())
}

/// Fire-and-forget manual check (called from a menu item or keyboard shortcut).
/// Errors are logged, not propagated.
pub fn check_for_update_manual(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = updater_check(app).await {
            tracing::warn!(err = %e, "manual update check failed");
        }
    });
}

#[cfg(not(debug_assertions))]
pub fn schedule_update_checks(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(10)).await;
        loop {
            if STAGED.lock().await.is_some() {
                return;
            }
            if let Err(e) = updater_check(app.clone()).await {
                tracing::warn!(err = %e, "scheduled update check failed");
            }
            tokio::time::sleep(std::time::Duration::from_secs(4 * 60 * 60)).await;
        }
    });
}
