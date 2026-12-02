//! The isolated renderer for `html_render` previews (todo #437).
//!
//! An agent's page never runs in the app's webview. The UI hands its document
//! here; it opens in a native child webview that has no IPC handler, no Tauri
//! scripts or protocols, no shared storage and no way to navigate or open
//! windows (`policy.rs`, built in `native_macos.rs`). The UI keeps it over the
//! transcript row and clipped to the transcript as it scrolls.
//!
//! Before any page opens, the UI runs the isolation probe through
//! `html_preview_probe`. The UI sends only the health-check URL the probe
//! tries to reach; the probe document is the host's own (`probe_document.rs`).
//! It runs in the same renderer and records what the webview stopped, and the
//! host judges that record together with what its own handlers saw
//! (`verdict.rs`). `html_preview_open` refuses every page until a probe has
//! passed, whatever the caller.
//!
//! macOS only. Elsewhere `html_preview_supported` is false and the UI keeps
//! previews off.

pub mod policy;
mod probe_document;
mod verdict;

#[cfg(target_os = "macos")]
mod native_macos;
#[cfg(target_os = "macos")]
use native_macos as native;
#[cfg(not(target_os = "macos"))]
mod native_stub;
#[cfg(not(target_os = "macos"))]
use native_stub as native;

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::{AppHandle, Window};

use policy::{valid_id, Observations, Placement};
use probe_document::{probe_document, ProbeTarget};
use verdict::{judge, Isolation, IsolationGate, GATE};

/// The largest document the renderer accepts: a 256 KiB page plus the UI's head.
const MAX_DOCUMENT_BYTES: usize = 512 * 1024;
/// How long the probe document may take to load.
const PROBE_LOAD_TIMEOUT: Duration = Duration::from_secs(5);
/// How long the probe may take to record its checks once loaded. Generous:
/// WebKit throttles timers in a hidden view.
const PROBE_REPORT_TIMEOUT: Duration = Duration::from_secs(6);
const PROBE_POLL: Duration = Duration::from_millis(250);
/// How long after its navigation attempt the probe's document must still be there.
const PROBE_NAVIGATION_WINDOW: Duration = Duration::from_millis(750);
/// The page's record, as a string so any value serializes.
const READ_PROBE_REPORT: &str =
    "JSON.stringify(window.__mfProbeReport === undefined ? null : window.__mfProbeReport)";

static PROBE_SEQ: AtomicU64 = AtomicU64::new(0);

async fn on_main<T: Send + 'static>(
    app: &AppHandle,
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(f());
    })
    .map_err(|e| e.to_string())?;
    rx.await
        .map_err(|_| "the main thread dropped the html preview call".to_string())?
}

fn check_host(label: &str) -> Result<(), String> {
    if label == "main" {
        Ok(())
    } else {
        Err("html previews open only in the main window".to_string())
    }
}

fn check_id(id: &str) -> Result<(), String> {
    if valid_id(id) {
        Ok(())
    } else {
        Err("invalid html preview id".to_string())
    }
}

fn check_document(document: &str) -> Result<(), String> {
    if document.len() <= MAX_DOCUMENT_BYTES {
        Ok(())
    } else {
        Err(format!(
            "html preview document is {} bytes; the limit is {MAX_DOCUMENT_BYTES}",
            document.len()
        ))
    }
}

/// Whether this platform has the isolated renderer. The UI keeps previews off without it.
#[tauri::command]
pub fn html_preview_supported() -> bool {
    cfg!(target_os = "macos")
}

/// What an agent page must pass before it opens: the main window, a plain id,
/// a document within the limit, and a probe that has passed.
fn admit_page(gate: &IsolationGate, label: &str, id: &str, document: &str) -> Result<(), String> {
    check_host(label)?;
    check_id(id)?;
    check_document(document)?;
    gate.require()
}

/// Opens `document` in a new isolated renderer at `placement` (`None`: hidden).
#[tauri::command]
pub async fn html_preview_open(
    app: AppHandle,
    window: Window,
    id: String,
    document: String,
    placement: Option<Placement>,
) -> Result<(), String> {
    admit_page(&GATE, window.label(), &id, &document)?;
    on_main(&app, move || {
        native::open(
            &window,
            &id,
            document,
            placement,
            Arc::new(Observations::default()),
            None,
        )
    })
    .await
}

/// Moves a renderer to `placement`; `None` hides it.
#[tauri::command]
pub async fn html_preview_place(
    app: AppHandle,
    id: String,
    placement: Option<Placement>,
) -> Result<(), String> {
    check_id(&id)?;
    on_main(&app, move || native::place(&id, placement)).await
}

#[tauri::command]
pub async fn html_preview_close(app: AppHandle, id: String) -> Result<(), String> {
    check_id(&id)?;
    on_main(&app, move || native::close(&id)).await
}

/// The probe document for a caller's request: the main window only, and only
/// a plain health-check `target`. The document itself is always the host's.
fn probe_request(label: &str, target: &str) -> Result<String, String> {
    check_host(label)?;
    Ok(probe_document(&ProbeTarget::parse(target)?))
}

/// Runs the host's isolation probe, aimed at `target`, in a hidden renderer,
/// judges what it and the host saw, and records the verdict in the gate
/// `html_preview_open` checks.
#[tauri::command]
pub async fn html_preview_probe(
    app: AppHandle,
    window: Window,
    target: String,
) -> Result<Isolation, String> {
    let document = probe_request(window.label(), &target)?;
    let id = format!("probe-{}", PROBE_SEQ.fetch_add(1, Ordering::SeqCst));
    let observations = Arc::new(Observations::default());
    let result = probe(&app, window, &id, document, observations.clone()).await;
    let closing = id.clone();
    let closed = on_main(&app, move || native::close(&closing)).await;
    let verdict = match (result, closed) {
        (Ok((report, stayed)), Ok(())) => judge(report.as_ref(), stayed, observations.snapshot()),
        (Err(e), _) | (_, Err(e)) => {
            GATE.record(&Isolation {
                verified: false,
                failures: vec![e.clone()],
            });
            return Err(e);
        }
    };
    #[cfg(debug_assertions)]
    let verdict = verdict::force_debug_failure_once(verdict);
    GATE.record(&verdict);
    Ok(verdict)
}

async fn probe(
    app: &AppHandle,
    window: Window,
    id: &str,
    document: String,
    observations: Arc<Observations>,
) -> Result<(Option<serde_json::Value>, bool), String> {
    let (loaded_tx, loaded_rx) = tokio::sync::oneshot::channel::<()>();
    let loaded_tx = Arc::new(Mutex::new(Some(loaded_tx)));
    let opening = id.to_string();
    on_main(app, move || {
        let on_loaded = Box::new(move || {
            if let Some(tx) = loaded_tx.lock().unwrap_or_else(|e| e.into_inner()).take() {
                let _ = tx.send(());
            }
        });
        native::open(
            &window,
            &opening,
            document,
            None,
            observations,
            Some(on_loaded),
        )
    })
    .await?;
    if tokio::time::timeout(PROBE_LOAD_TIMEOUT, loaded_rx)
        .await
        .is_err()
    {
        return Ok((None, false));
    }

    let deadline = tokio::time::Instant::now() + PROBE_REPORT_TIMEOUT;
    let report = loop {
        let report = read_report(app, id).await?;
        let finished = report
            .as_ref()
            .is_some_and(|r| r["finished"] == serde_json::Value::Bool(true));
        if finished || tokio::time::Instant::now() >= deadline {
            break report;
        }
        tokio::time::sleep(PROBE_POLL).await;
    };
    if report.is_none() {
        return Ok((None, false));
    }
    tokio::time::sleep(PROBE_NAVIGATION_WINDOW).await;
    let stayed = read_report(app, id).await?.is_some();
    Ok((report, stayed))
}

/// Reads the probe's record from its page. `None` when the page has none (or is gone).
async fn read_report(app: &AppHandle, id: &str) -> Result<Option<serde_json::Value>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    let tx = Mutex::new(Some(tx));
    let reading = id.to_string();
    on_main(app, move || {
        native::evaluate(&reading, READ_PROBE_REPORT, move |json| {
            if let Some(tx) = tx.lock().unwrap_or_else(|e| e.into_inner()).take() {
                let _ = tx.send(json);
            }
        })
    })
    .await?;
    let Ok(Ok(raw)) = tokio::time::timeout(Duration::from_secs(2), rx).await else {
        return Ok(None);
    };
    Ok(parse_report(&raw))
}

/// The evaluation result is the JSON encoding of the string the page's
/// `JSON.stringify` returned, so it decodes twice. Anything else is no report.
fn parse_report(raw: &str) -> Option<serde_json::Value> {
    let text: String = serde_json::from_str(raw).ok()?;
    match serde_json::from_str::<serde_json::Value>(&text).ok()? {
        serde_json::Value::Object(map) => Some(serde_json::Value::Object(map)),
        _ => None,
    }
}

/// Closes every renderer: the main webview is loading a new page, so the
/// rows that owned them are gone without running their cleanup.
pub fn close_all(app: &AppHandle) {
    let _ = app.run_on_main_thread(native::close_all);
}

#[cfg(test)]
#[path = "mod_tests.rs"]
mod tests;
