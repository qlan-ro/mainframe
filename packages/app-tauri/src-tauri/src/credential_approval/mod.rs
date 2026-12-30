//! Approving credential changes on this Mac. A worker accepts one only with a
//! signature of the key in this Mac's keychain, and the only way to a signature
//! is a person in the approval window. Contract: `docs/projects/CREDENTIALS.md`.
//!
//! - `commands`: what the main window may ask
//! - `plugin`: what the approval window may do
//! - `desk`: the request on screen, and signing it

mod canonical;
pub mod commands;
mod daemon;
mod desk;
mod failure;
mod keys;
mod known;
mod plugin;
mod secret;
mod text;
mod view;
mod window;
mod wire;
mod workers;

pub use plugin::init;
pub use window::LABEL as WINDOW_LABEL;

use std::time::Duration;

use tauri::{AppHandle, Manager};

use desk::Desk;
use failure::Failure;
pub use known::KnownWorkers;

use crate::commands::daemons;

const START_ATTEMPTS: usize = 60;

pub fn desk() -> Desk {
    let known = KnownWorkers::beside(&daemons::resolve_registry_path(None));
    Desk::new(Box::new(keys::SystemKeys), known)
}

/// Gives this Mac's daemon its key as soon as it answers, before anyone else
/// can register one. A debug build waits until the credentials are used: each
/// rebuild is another app to the keychain and would ask for the password.
pub fn register_on_start(app: &AppHandle) {
    if cfg!(debug_assertions) || !cfg!(target_os = "macos") {
        return;
    }
    for _ in 0..START_ATTEMPTS {
        let connected = workers::local().and_then(|worker| app.state::<Desk>().connect(&worker));
        match connected {
            Err(Failure::Unreachable) => std::thread::sleep(Duration::from_secs(1)),
            Err(failure) => {
                let code = failure.code();
                tracing::warn!(code, "this Mac cannot approve credential changes");
                return;
            }
            Ok(_) => return,
        }
    }
    tracing::warn!("the daemon did not answer; its signing key was not checked");
}

#[cfg(test)]
mod canonical_tests;
#[cfg(test)]
mod daemon_tests;
#[cfg(test)]
mod desk_tests;
#[cfg(test)]
mod fakes;
#[cfg(test)]
mod window_access_tests;
