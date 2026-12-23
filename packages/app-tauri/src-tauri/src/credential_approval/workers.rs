//! How native code reaches a worker the main window names. The address and the
//! token come from this Mac's own records, never from the window.

use std::sync::Arc;

use tauri::{AppHandle, Manager};
use url::Url;
use zeroize::Zeroizing;

use super::daemon::{Auth, HttpDaemon};
use super::failure::Failure;
use super::view::Worker;
use crate::commands::{auth, daemons};
use crate::personal_worker::PersonalWorkers;

pub const LOCAL: &str = "local";
const SSH: &str = "ssh:";

pub fn find(app: &AppHandle, id: &str) -> Result<Worker, Failure> {
    if id == LOCAL {
        return local();
    }
    let token = daemons::daemon_token_get(id.to_string())
        .map(Zeroizing::new)
        .filter(|token| !token.is_empty())
        .ok_or(Failure::NotPaired)?;
    let (name, host, base) = match id.strip_prefix(SSH) {
        Some(ssh_id) => over_ssh(app, ssh_id)?,
        None => over_https(id)?,
    };
    let base = Url::parse(&base).map_err(|_| Failure::UnknownWorker)?;
    Ok(Worker {
        id: id.to_string(),
        name,
        host: Some(host),
        daemon: Arc::new(HttpDaemon::new(base, Auth::Device(token))?),
    })
}

/// Another program can hold the port when our own daemon is not running, so
/// the token goes there only while it is.
pub fn local() -> Result<Worker, Failure> {
    if !crate::external_daemon() && !crate::DAEMON.status().starts_with("running:") {
        return Err(Failure::Unreachable);
    }
    let token = auth::local_credential_token().ok_or(Failure::Unreachable)?;
    let base = format!("http://127.0.0.1:{}", crate::daemon_port());
    let base = Url::parse(&base).map_err(|_| Failure::Unreachable)?;
    Ok(Worker {
        id: LOCAL.to_string(),
        name: "This Mac".to_string(),
        host: None,
        daemon: Arc::new(HttpDaemon::new(base, Auth::AppToken(token))?),
    })
}

pub fn local_worker_id() -> Option<String> {
    let status = local().and_then(|worker| worker.daemon.status());
    status.ok().map(|status| status.worker_id)
}

/// The forward ends on this computer and SSH encrypts the rest of the way.
fn over_ssh(app: &AppHandle, ssh_id: &str) -> Result<(String, String, String), Failure> {
    let workers = app.state::<PersonalWorkers>();
    let known = workers.list().map_err(|_| Failure::UnknownWorker)?;
    let worker = known
        .into_iter()
        .find(|worker| worker.worker_id == ssh_id)
        .ok_or(Failure::UnknownWorker)?;
    if worker.cloud_worker_id.is_some() {
        return Err(Failure::ProjectWorker);
    }
    let base = worker.base_url.ok_or(Failure::Unreachable)?;
    Ok((worker.label, worker.target, base))
}

fn over_https(id: &str) -> Result<(String, String, String), Failure> {
    let worker = daemons::read_registry(&daemons::resolve_registry_path(None))
        .into_iter()
        .find(|worker| worker.id == id)
        .ok_or(Failure::UnknownWorker)?;
    if worker.scheme.as_deref().is_some_and(|s| s != "https") {
        return Err(Failure::Insecure);
    }
    let base = format!("https://{}", worker.host);
    Ok((worker.label, worker.host, base))
}
