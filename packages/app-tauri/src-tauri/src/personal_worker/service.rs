//! The three explicit user actions (set up, reconnect, disconnect) and the
//! worker list. Operations run one at a time, and each remote step is
//! idempotent, so a failed setup can simply be retried.

use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;

use super::connect::Connected;
use super::error::WorkerError;
use super::ports::Ports;
use super::release::validate_version;
use super::session::{ExitHook, Sessions};
use super::store::{random_hex, random_port, Store, WorkerRecord};
use super::target::{label_for, SshTarget};

/// Remote ports are picked here; the daemon itself binds 127.0.0.1 only.
pub const REMOTE_PORTS: (u16, u16) = (20000, 60000);

/// A short-lived code for `/api/auth/confirm`. Never logged or stored.
#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct PairingCode(pub(super) String);

impl std::fmt::Debug for PairingCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("PairingCode(<redacted>)")
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    pub worker_id: String,
    pub label: String,
    pub base_url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Setup {
    #[serde(flatten)]
    pub connection: Connection,
    pub pairing_code: PairingCode,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerSummary {
    pub worker_id: String,
    pub label: String,
    pub target: String,
    pub version: Option<String>,
    pub base_url: Option<String>,
}

pub struct Service<P: Ports> {
    pub(super) ports: P,
    pub(super) store: Store,
    pub(super) version: String,
    pub(super) control_root: PathBuf,
    pub(super) sessions: Arc<Sessions>,
    ops: tokio::sync::Mutex<()>,
    pub(super) provider_ops: tokio::sync::Mutex<()>,
}

impl<P: Ports> Service<P> {
    pub fn new(
        ports: P,
        store: Store,
        version: String,
        control_root: PathBuf,
        on_exit: ExitHook,
    ) -> Self {
        Self {
            ports,
            store,
            version,
            control_root,
            sessions: Sessions::new(on_exit),
            ops: tokio::sync::Mutex::new(()),
            provider_ops: tokio::sync::Mutex::new(()),
        }
    }

    pub fn sessions(&self) -> &Arc<Sessions> {
        &self.sessions
    }

    /// Installs this app's release in the login's own home, starts it,
    /// forwards it to this Mac and returns a pairing code, minted on the
    /// server, for the client to exchange at `/api/auth/confirm`.
    pub async fn setup(&self, raw_target: &str, label: Option<&str>) -> Result<Setup, WorkerError> {
        ensure_supported()?;
        let target = SshTarget::parse(raw_target)?;
        let label = label_for(&target, label)?;
        validate_version(&self.version)?;
        let _op = self.ops.lock().await;
        let mut record = self.record_for(&target, label)?;
        self.install(&target, &mut record).await?;
        let Connected { connection, pid } = self.connect(&target, &mut record).await?;
        match self.pairing_code(&target, pid).await {
            Ok(pairing_code) => Ok(Setup {
                connection,
                pairing_code,
            }),
            Err(err) => {
                self.sessions.stop(&record.id).await;
                Err(err)
            }
        }
    }

    /// Starts the worker if it stopped and opens a fresh forward. The client
    /// reuses its existing pairing; no code is issued.
    pub async fn reconnect(&self, worker_id: &str) -> Result<Connection, WorkerError> {
        ensure_supported()?;
        let _op = self.ops.lock().await;
        let mut record = self.store.get(worker_id)?;
        let target = SshTarget::parse(&record.target)?;
        Ok(self.connect(&target, &mut record).await?.connection)
    }

    /// Closes this Mac's forward. The worker keeps running on the server.
    pub async fn disconnect(&self, worker_id: &str) -> Result<(), WorkerError> {
        let _op = self.ops.lock().await;
        self.store.get(worker_id)?;
        self.sessions.stop(worker_id).await;
        Ok(())
    }

    pub fn list(&self) -> Result<Vec<WorkerSummary>, WorkerError> {
        Ok(self
            .store
            .load()?
            .into_iter()
            .map(|record| WorkerSummary {
                base_url: self.sessions.base_url(&record.id),
                worker_id: record.id,
                label: record.label,
                target: record.target,
                version: record.version,
            })
            .collect())
    }

    fn record_for(&self, target: &SshTarget, label: String) -> Result<WorkerRecord, WorkerError> {
        let destination = target.destination();
        let record = match self.store.find_target(&destination)? {
            Some(existing) => WorkerRecord { label, ..existing },
            None => WorkerRecord {
                id: random_hex(16),
                target: destination,
                label,
                version: None,
                remote_port: random_port(REMOTE_PORTS.0, REMOTE_PORTS.1),
                local_port: None,
            },
        };
        self.store.upsert(&record)?;
        Ok(record)
    }
}

pub(super) fn ensure_supported() -> Result<(), WorkerError> {
    if cfg!(unix) {
        Ok(())
    } else {
        Err(WorkerError::Unsupported)
    }
}
