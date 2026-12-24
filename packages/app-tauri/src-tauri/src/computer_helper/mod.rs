//! Starts and stops the Computer Use helper, a signed app of its own inside
//! this one. Contract: `packages/computer-use-helper/README.md`.
//!
//! - `commands`: what Settings may ask
//! - `supervisor`: when the helper runs, and when to give up on it
//! - `daemon`: whether this Mac's daemon wants it
//! - `launch`: macOS opens it, never this process, so that the permissions a
//!   person gives it stay its own

pub mod commands;
#[cfg(target_os = "macos")]
mod daemon;
#[cfg(target_os = "macos")]
mod launch;
#[cfg(any(target_os = "macos", test))]
mod supervisor;

use std::sync::mpsc::Sender;
use std::sync::Mutex;

use serde::Serialize;

/// Told to the main window as `computer-helper:status`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub enum Status {
    /// Not a Mac, or this app didn't start the daemon.
    Unsupported,
    /// Computer Use is switched off.
    Off,
    /// This copy of the app doesn't contain the helper.
    Missing,
    Starting,
    Running,
    /// It kept ending, so it stays closed until the person tries again.
    Failed,
}

pub struct ComputerHelper {
    status: Mutex<Status>,
    try_again: Mutex<Option<Sender<()>>>,
}

impl ComputerHelper {
    pub fn new() -> Self {
        Self {
            status: Mutex::new(Status::Unsupported),
            try_again: Mutex::new(None),
        }
    }

    fn status(&self) -> Status {
        *self.status.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn try_again(&self) {
        let sender = self.try_again.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(sender) = sender.as_ref() {
            /* expected */
            let _ = sender.send(()); // The loop ends only with the app.
        }
    }

    /// Whether that is news.
    #[cfg(target_os = "macos")]
    fn set(&self, status: Status) -> bool {
        let mut current = self.status.lock().unwrap_or_else(|e| e.into_inner());
        std::mem::replace(&mut *current, status) != status
    }
}

/// Follows the setting for as long as the app runs. The helper itself quits
/// when this process ends.
#[cfg(target_os = "macos")]
pub fn start(app: &tauri::AppHandle, port: u16) {
    use tauri::Manager;

    if crate::external_daemon() {
        tracing::info!("the daemon is external, so the Computer Use helper is not started");
        return;
    }
    let (sender, retries) = std::sync::mpsc::channel();
    let helper = app.state::<ComputerHelper>();
    helper.set(Status::Off);
    *helper.try_again.lock().unwrap_or_else(|e| e.into_inner()) = Some(sender);
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("computer-helper".into())
        .spawn(move || follow(&app, port, &retries));
    if let Err(error) = spawned {
        tracing::error!(%error, "could not start the thread for the Computer Use helper");
    }
}

#[cfg(target_os = "macos")]
fn follow(app: &tauri::AppHandle, port: u16, retries: &std::sync::mpsc::Receiver<()>) {
    use std::time::{Duration, Instant};
    use tauri::{Emitter, Manager};

    /// Settings shows "Starting…" for 10 seconds after the switch.
    const POLL: Duration = Duration::from_secs(3);

    let daemon = daemon::Daemon::new(port);
    let mut supervisor = supervisor::Supervisor::new(launch::MacLauncher::new());
    let mut wanted = false;
    loop {
        // While the daemon doesn't answer, what it said last holds.
        wanted = daemon.wants_helper().unwrap_or(wanted);
        let status = supervisor.tick(Instant::now(), wanted);
        if app.state::<ComputerHelper>().set(status) {
            tracing::info!("the Computer Use helper is now {status:?}");
            if let Err(error) = app.emit_to("main", "computer-helper:status", status) {
                tracing::warn!(%error, "could not tell the window about the Computer Use helper");
            }
        }
        if retries.recv_timeout(POLL).is_ok() {
            supervisor.forget_failures();
        }
    }
}

#[cfg(test)]
mod supervisor_tests;
