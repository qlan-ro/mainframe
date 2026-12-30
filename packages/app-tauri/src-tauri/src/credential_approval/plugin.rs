//! The commands of the approval window. They form a plugin of their own so that
//! `capabilities/credential-approval.json` can give them to that window alone:
//! the main window, previews and any other page are refused before they run.

use std::time::Instant;

use tauri::plugin::TauriPlugin;
use tauri::{Emitter, Manager, Runtime, State, Window, WindowEvent};

use super::desk::{Desk, Subject};
use super::failure::Failure;
use super::secret::Secret;
use super::view::View;
use super::window::LABEL;

/// Tells the main window that a request ended here, and how.
const ENDED: &str = "credential-approval:ended";

#[derive(Clone, serde::Serialize)]
struct Ended {
    #[serde(flatten)]
    subject: Subject,
    outcome: &'static str,
}

fn report<R: Runtime>(window: &Window<R>, subject: Subject, outcome: &'static str) {
    let ended = Ended { subject, outcome };
    if let Err(error) = window.emit_to("main", ENDED, ended) {
        tracing::warn!(%error, "could not report the end of a credential request");
    }
}

/// The capability already says so. This holds even if one is ever widened.
fn is_approval_window<R: Runtime>(window: &Window<R>) -> Result<(), Failure> {
    if window.label() == LABEL {
        return Ok(());
    }
    tracing::warn!(label = window.label(), "approval command refused");
    Err(Failure::NotOpen)
}

#[tauri::command(async)]
fn show<R: Runtime>(window: Window<R>, desk: State<'_, Desk>) -> Result<View, Failure> {
    is_approval_window(&window)?;
    desk.show(Instant::now())
}

#[tauri::command(async)]
fn approve<R: Runtime>(
    window: Window<R>,
    desk: State<'_, Desk>,
    request_id: String,
    value: Option<Secret>,
    every_session: Option<bool>,
) -> Result<(), Failure> {
    is_approval_window(&window)?;
    let decided = desk.approve(
        &request_id,
        value,
        every_session.unwrap_or_default(),
        Instant::now(),
    );
    settle(&window, &desk, decided, "approved")
}

#[tauri::command(async)]
fn decline<R: Runtime>(
    window: Window<R>,
    desk: State<'_, Desk>,
    request_id: String,
) -> Result<(), Failure> {
    is_approval_window(&window)?;
    let decided = desk.decline(&request_id);
    settle(&window, &desk, decided, "declined")
}

/// Leaves the request waiting.
#[tauri::command]
fn dismiss<R: Runtime>(window: Window<R>) -> Result<(), Failure> {
    is_approval_window(&window)?;
    window.destroy().map_err(|_| Failure::Window)
}

/// Tells the main window about a decision or a final failure. After a decision
/// the window closes; after a failure it stays to say why.
fn settle<R: Runtime>(
    window: &Window<R>,
    desk: &Desk,
    decided: Result<(), Failure>,
    outcome: &'static str,
) -> Result<(), Failure> {
    let outcome = match &decided {
        Ok(()) => outcome,
        Err(failure) if failure.code() == "request_expired" => "expired",
        Err(failure) if failure.is_final() && *failure != Failure::NotOpen => "failed",
        Err(_) => return decided,
    };
    if let Some(subject) = desk.subject() {
        report(window, subject, outcome);
    }
    if decided.is_ok() {
        if let Err(error) = window.destroy() {
            tracing::warn!(%error, "could not close the approval window");
            desk.close();
        }
    }
    decided
}

#[tauri::command]
fn open_session<R: Runtime>(window: Window<R>, desk: State<'_, Desk>) -> Result<(), Failure> {
    is_approval_window(&window)?;
    let subject = desk.subject().ok_or(Failure::NotOpen)?;
    let view = desk.show(Instant::now())?;
    let chat_id = view
        .request
        .grant
        .and_then(|g| g.chat_id)
        .ok_or(Failure::NotOpen)?;
    let main = window.get_webview_window("main").ok_or(Failure::Window)?;
    main.show().map_err(|_| Failure::Window)?;
    main.set_focus().map_err(|_| Failure::Window)?;
    window
        .emit_to(
            "main",
            "credential-approval:open-session",
            (subject.worker_id, chat_id),
        )
        .map_err(|_| Failure::Window)
}

#[tauri::command]
fn fit<R: Runtime>(window: Window<R>, height: f64) -> Result<(), Failure> {
    is_approval_window(&window)?;
    let scale = window.scale_factor().map_err(|_| Failure::Window)?;
    let width = window
        .inner_size()
        .map_err(|_| Failure::Window)?
        .to_logical::<f64>(scale)
        .width;
    let limit = window
        .current_monitor()
        .ok()
        .flatten()
        .map_or(720., |m| f64::from(m.size().height) / scale - 110.);
    window
        .set_size(tauri::LogicalSize::new(
            width,
            height.clamp(320., limit.max(320.)),
        ))
        .map_err(|_| Failure::Window)
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("credential-approval")
        .invoke_handler(tauri::generate_handler![
            show,
            approve,
            decline,
            dismiss,
            open_session,
            fit
        ])
        .on_window_ready(|window| {
            if window.label() != LABEL {
                return;
            }
            let closed = window.clone();
            window.on_window_event(move |event| {
                if !matches!(event, WindowEvent::Destroyed) {
                    return;
                }
                if let Some(subject) = closed.state::<Desk>().close() {
                    report(&closed, subject, "closed");
                }
            });
        })
        .build()
}
