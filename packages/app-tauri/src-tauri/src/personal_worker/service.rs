//! The setup steps (check the server, install, start), reconnect, disconnect
//! and the worker list. Operations run one at a time, and each remote step is
//! idempotent, so a failed setup continues from the step that failed.

use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;

use super::connect::Connected;
use super::error::WorkerError;
use super::ports::Ports;
use super::release::validate_version;
use super::remote::{parse_stopped, AfterReboot};
use super::session::{ExitHook, Sessions};
use super::site::{valid_cloud_url, valid_project_worker};
use super::store::{random_hex, random_port, ProjectWorker, Store, WorkerRecord};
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
    pub after_reboot: AfterReboot,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Started {
    #[serde(flatten)]
    pub connection: Connection,
    pub pairing_code: PairingCode,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Checked {
    pub worker_id: String,
    pub label: String,
    /// This app's release is already there, so nothing will be downloaded.
    pub installed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerSummary {
    pub worker_id: String,
    pub label: String,
    pub target: String,
    pub version: Option<String>,
    pub base_url: Option<String>,
    /// The project worker's ID in Cloud, once it has been started for one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cloud_worker_id: Option<String>,
}

pub struct Service<P: Ports> {
    pub(super) ports: P,
    pub(super) store: Store,
    pub(super) version: String,
    pub(super) control_root: PathBuf,
    pub(super) sessions: Arc<Sessions>,
    pub(super) ops: tokio::sync::Mutex<()>,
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

    /// Checks the login and the server and remembers the worker. A project
    /// worker is always a separate one, under the public ID the client gave it.
    pub async fn check_server(
        &self,
        raw_target: &str,
        label: Option<&str>,
        project_worker: Option<&str>,
    ) -> Result<Checked, WorkerError> {
        ensure_supported()?;
        let target = SshTarget::parse(raw_target)?;
        let label = label_for(&target, label)?;
        validate_version(&self.version)?;
        let _op = self.ops.lock().await;
        let record = self.record_for(&target, label, project_worker)?;
        let installed = self.prepare(&record.site()?).await?.installed;
        self.store.upsert(&record)?;
        Ok(Checked {
            worker_id: record.id,
            label: record.label,
            installed,
        })
    }

    /// Installs this app's release in the worker's folder, unless it is there.
    pub async fn install(&self, worker_id: &str) -> Result<(), WorkerError> {
        ensure_supported()?;
        validate_version(&self.version)?;
        let _op = self.ops.lock().await;
        let mut record = self.store.get(worker_id)?;
        self.install_release(&mut record).await
    }

    /// Starts the personal worker, forwards it to this Mac and returns a
    /// pairing code, minted on the server, for the client to exchange at
    /// `/api/auth/confirm`.
    pub async fn start(
        &self,
        worker_id: &str,
        cloud_url: Option<&str>,
    ) -> Result<Started, WorkerError> {
        let _op = self.ops.lock().await;
        let mut record = self.personal(worker_id)?;
        self.remember_cloud(&mut record, cloud_url)?;
        let Connected { connection, pid } = self.connect(&mut record).await?;
        match self.pairing_code(&record.site()?, pid).await {
            Ok(pairing_code) => Ok(Started {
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
    pub async fn reconnect(
        &self,
        worker_id: &str,
        cloud_url: Option<&str>,
    ) -> Result<Connection, WorkerError> {
        let _op = self.ops.lock().await;
        let mut record = self.personal(worker_id)?;
        self.remember_cloud(&mut record, cloud_url)?;
        Ok(self.connect(&mut record).await?.connection)
    }

    /// Closes this Mac's forward. The worker keeps running on the server.
    pub async fn disconnect(&self, worker_id: &str) -> Result<(), WorkerError> {
        let _op = self.ops.lock().await;
        self.store.get(worker_id)?;
        self.sessions.stop(worker_id).await;
        Ok(())
    }

    /// Data, releases and sign-ins stay, so the worker can be started again.
    pub async fn stop(&self, worker_id: &str) -> Result<(), WorkerError> {
        ensure_supported()?;
        let _op = self.ops.lock().await;
        let record = self.store.get(worker_id)?;
        self.sessions.stop(worker_id).await;
        let reply = self.run_script(&record.site()?, &["stop"]).await?;
        parse_stopped(&reply, &self.version)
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
                cloud_worker_id: record
                    .project
                    .and_then(|project| project.workspace)
                    .map(|workspace| workspace.worker_id),
            })
            .collect())
    }

    /// Keeps the last address when this app has none, or one only this Mac can reach.
    fn remember_cloud(
        &self,
        record: &mut WorkerRecord,
        cloud_url: Option<&str>,
    ) -> Result<(), WorkerError> {
        match cloud_url.filter(|url| valid_cloud_url(url)) {
            Some(url) if record.cloud_url.as_deref() != Some(url) => {
                record.cloud_url = Some(url.to_string());
                self.store.upsert(record)
            }
            _ => Ok(()),
        }
    }

    fn personal(&self, worker_id: &str) -> Result<WorkerRecord, WorkerError> {
        ensure_supported()?;
        let record = self.store.get(worker_id)?;
        match record.project {
            None => Ok(record),
            Some(_) => Err(WorkerError::UnknownWorker),
        }
    }

    fn record_for(
        &self,
        target: &SshTarget,
        label: String,
        project_worker: Option<&str>,
    ) -> Result<WorkerRecord, WorkerError> {
        let destination = target.destination();
        let existing = match project_worker {
            Some(id) if !valid_project_worker(id) => return Err(WorkerError::InvalidWorkspace),
            Some(id) => self.store.find_project(id)?,
            None => self.store.find_personal(&destination)?,
        };
        let port = || random_port(REMOTE_PORTS.0, REMOTE_PORTS.1);
        Ok(match existing {
            Some(existing) if existing.target == destination => WorkerRecord { label, ..existing },
            _ => WorkerRecord {
                id: project_worker.map_or_else(|| random_hex(16), str::to_string),
                target: destination,
                label,
                version: None,
                remote_port: port(),
                local_port: None,
                cloud_url: None,
                project: project_worker.map(|_| ProjectWorker {
                    gateway_port: port(),
                    workspace: None,
                }),
            },
        })
    }
}

pub(super) fn ensure_supported() -> Result<(), WorkerError> {
    if cfg!(unix) {
        Ok(())
    } else {
        Err(WorkerError::Unsupported)
    }
}
