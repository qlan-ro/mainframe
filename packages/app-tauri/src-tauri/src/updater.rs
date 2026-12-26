//! Stage an update once and restart only after checking local work.

pub mod channel;
pub mod error_classifier;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::{Updater, UpdaterExt};

static STAGED: tokio::sync::Mutex<Option<String>> = tokio::sync::Mutex::const_new(None);

use channel::UpdateChannel;
use error_classifier::{classify, UpdateErrorKind};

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
/// The JS bridge (`lib/tauri/bridge.ts`) listens on the `update:status` event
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
/// Bridge: `invoke('updater_check')` in `lib/tauri/bridge.ts`.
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
    match updater.check().await {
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
        Err(e) => {
            let message = e.to_string();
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
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Err("no update available to download".to_string());
    };
    let version = update.version.clone();
    let app2 = app.clone();
    let mut received: u64 = 0;
    let bytes = update
        .download(
            move |chunk_len, total| {
                received += chunk_len as u64;
                if let Some(total) = total {
                    let percent = (received as f64 / total as f64) * 100.0;
                    emit_status(&app2, UpdateStatus::Downloading { percent });
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    update.install(bytes).map_err(|e| e.to_string())?;
    *staged = Some(version.clone());
    emit_status(&app, UpdateStatus::Downloaded { version });
    Ok(())
}

#[derive(serde::Deserialize)]
struct RestartWork {
    pid: u32,
    count: usize,
}

#[tauri::command]
pub async fn updater_live_work() -> Result<usize, String> {
    tokio::task::spawn_blocking(|| {
        let agent = ureq::Agent::config_builder()
            .proxy(None)
            .max_redirects(0)
            .timeout_global(Some(std::time::Duration::from_secs(2)))
            .build()
            .new_agent();
        let url = format!("http://127.0.0.1:{}/api/restart-work", crate::daemon_port());
        let mut response = agent.get(&url).call().ok()?;
        if !response.status().is_success() {
            return None;
        }
        let work: RestartWork =
            serde_json::from_str(&response.body_mut().read_to_string().ok()?).ok()?;
        crate::DAEMON.owns(work.pid).then_some(work.count)
    })
    .await
    .ok()
    .flatten()
    .ok_or_else(|| "Could not check running sessions".to_owned())
}

#[tauri::command]
pub async fn updater_install(app: AppHandle, expected: usize) -> Result<(), String> {
    if STAGED.lock().await.is_none() {
        return Err("No update is ready".into());
    }
    if updater_live_work().await? != expected {
        return Err("Running sessions changed".into());
    }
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
