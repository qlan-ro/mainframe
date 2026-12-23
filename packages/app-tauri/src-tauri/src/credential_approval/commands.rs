//! What the main window may ask. Neither command signs, approves, or answers
//! with a key or a token; both reject with `{ code, message, final }`.
//!
//! - `credential_signer_check({ workerId })` → `null` once this Mac's key
//!   controls the worker. Registers it on a worker that has none.
//! - `credential_request_open({ workerId, requestId })` → `null` once the
//!   approval window shows that request
//! - event `credential-approval:ended` with `{ workerId, requestId, outcome }`,
//!   where `outcome` is `approved`, `declined`, `expired`, `failed` or `closed`
//!   (the window went away and the request still waits)
//!
//! `workerId` is `local` or the id of a paired worker on this Mac.

use tauri::{AppHandle, Manager};

use super::desk::{Desk, Shown};
use super::failure::Failure;
use super::{window, workers};

const MAX_ID: usize = 64;

#[tauri::command(async)]
pub fn credential_signer_check(app: AppHandle, worker_id: String) -> Result<(), Failure> {
    supported()?;
    let worker = workers::find(&app, &worker_id)?;
    app.state::<Desk>()
        .connect(worker.daemon.as_ref())
        .map(|_| ())
}

#[tauri::command(async)]
pub fn credential_request_open(
    app: AppHandle,
    worker_id: String,
    request_id: String,
) -> Result<(), Failure> {
    supported()?;
    if !is_request_id(&request_id) {
        return Err(Failure::NotShowable);
    }
    let worker = workers::find(&app, &worker_id)?;
    let this_mac = (worker_id != workers::LOCAL)
        .then(workers::local_worker_id)
        .flatten();
    let desk = app.state::<Desk>();
    match desk.open(worker, &request_id, this_mac.as_deref()) {
        Ok(Shown::Already) => window::focus(&app),
        Ok(Shown::Now) => window::show(&app).inspect_err(|_| drop(desk.close())),
        Err(Failure::AlreadyOpen) => {
            // One that is closing has no window left to raise.
            let _ = window::focus(&app);
            Err(Failure::AlreadyOpen)
        }
        Err(failure) => Err(failure),
    }
}

fn supported() -> Result<(), Failure> {
    if cfg!(target_os = "macos") {
        Ok(())
    } else {
        Err(Failure::MacOnly)
    }
}

/// It becomes part of a path on the worker.
fn is_request_id(id: &str) -> bool {
    (1..=MAX_ID).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
