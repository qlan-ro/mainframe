//! Starts the daemon again whenever it dies on its own, and remembers why it died.

use std::io::ErrorKind;
use std::net::{Ipv4Addr, TcpListener};

use super::*;

const POLL: Duration = Duration::from_millis(500);
/// A daemon that ran this long is healthy: its last failure is history.
const SETTLED: Duration = Duration::from_secs(60);
const MAX_DELAY: Duration = Duration::from_secs(30);

impl DaemonHandle {
    /// Keeps the daemon running until shutdown takes over. The wait before a restart
    /// starts at `first_delay` and doubles while the daemon keeps dying young. An
    /// external daemon is left alone.
    pub fn supervise(&self, first_delay: Duration) {
        let Some(config) = self.config.clone() else {
            return;
        };
        let child = Arc::clone(&self.child);
        std::thread::spawn(move || {
            let mut delay = first_delay;
            let mut started = Instant::now();
            loop {
                std::thread::sleep(POLL);
                // Held across a spawn, so shutdown either prevents it or finds the new daemon.
                let mut owned = child.lock().unwrap_or_else(|e| e.into_inner());
                if owned.stopping {
                    return;
                }
                let exit = owned.process.as_mut().map(Child::try_wait);
                let failure = match exit {
                    Some(Ok(None)) => {
                        // Settles a secret the daemon just made, before anyone edits it.
                        if let Some(place) = &owned.place {
                            place.auth_secret();
                        }
                        if started.elapsed() >= SETTLED {
                            owned.failure = None;
                            delay = first_delay;
                        }
                        continue;
                    }
                    Some(Ok(Some(status))) => {
                        exit_reason(status, config.daemon_port, owned.place.as_deref())
                    }
                    Some(Err(error)) => {
                        tracing::warn!(%error, "daemon exit watch failed");
                        return;
                    }
                    None => match spawn_child(&config) {
                        Ok((process, place)) => {
                            owned.started(process, place);
                            started = Instant::now();
                            continue;
                        }
                        Err(error) => format!("Mainframe’s worker on this computer can’t start: {error}"),
                    },
                };
                tracing::error!(%failure, "daemon sidecar is down");
                owned.process = None;
                owned.failure = Some(failure);
                drop(owned);
                std::thread::sleep(delay);
                delay = (delay * 2).min(MAX_DELAY);
            }
        });
    }
}

/// Mirrors `DATA_FOLDER_IN_USE` of `mainframe-daemon`.
const DATA_FOLDER_IN_USE: i32 = 3;

/// The other daemon on the same data folder writes its name there.
fn data_folder_holder(daemon: Option<&DaemonPlace>) -> String {
    daemon
        .and_then(|daemon| std::fs::read_to_string(daemon.data_dir.join("daemon.lock")).ok())
        .filter(|holder| !holder.is_empty())
        .unwrap_or_else(|| "Another copy of Mainframe".to_string())
}

fn exit_reason(status: ExitStatus, port: u16, daemon: Option<&DaemonPlace>) -> String {
    tracing::warn!(%status, "daemon exited on its own");
    if status.code() == Some(DATA_FOLDER_IN_USE) {
        let holder = data_folder_holder(daemon);
        return format!(
            "{holder} already works with this data. Mainframe starts once that copy is closed."
        );
    }
    let taken = TcpListener::bind((Ipv4Addr::LOCALHOST, port))
        .is_err_and(|error| error.kind() == ErrorKind::AddrInUse);
    if taken {
        format!("Another program is using port {port}. Mainframe starts once that port is free.")
    } else {
        "Mainframe’s worker stopped unexpectedly. Starting it again.".to_string()
    }
}

#[cfg(all(test, unix))]
#[path = "supervise_tests.rs"]
mod tests;
