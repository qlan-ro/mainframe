//! Starts a project worker: the owner's workspace daemon and the gateway that
//! checks every caller with Cloud. Neither is forwarded to this Mac; people
//! reach the gateway through the address the project publishes.

use serde::Serialize;

use super::connect::START_ATTEMPTS;
use super::error::WorkerError;
use super::ports::Ports;
use super::remote::{parse_workspace, AfterReboot};
use super::service::{ensure_supported, Service, REMOTE_PORTS};
use super::site::Workspace;
use super::store::{random_port, ProjectWorker, WorkerRecord};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceStarted {
    /// The server's loopback port the public address has to lead to.
    pub gateway_port: u16,
    pub after_reboot: AfterReboot,
}

impl<P: Ports> Service<P> {
    /// Leaves whatever already runs alone, so this also brings a workspace
    /// back after the server restarted without it.
    pub async fn start_workspace(
        &self,
        worker_id: &str,
        workspace: Option<Workspace>,
    ) -> Result<WorkspaceStarted, WorkerError> {
        ensure_supported()?;
        let _op = self.ops.lock().await;
        let mut record = self.store.get(worker_id)?;
        let project = record.project.take().ok_or(WorkerError::UnknownWorker)?;
        let workspace = workspace
            .or(project.workspace)
            .ok_or(WorkerError::InvalidWorkspace)?;
        workspace.validate()?;
        record.project = Some(ProjectWorker {
            workspace: Some(workspace.clone()),
            gateway_port: project.gateway_port,
        });
        self.store.upsert(&record)?;
        self.bring_up(record, &workspace).await
    }

    async fn bring_up(
        &self,
        mut record: WorkerRecord,
        workspace: &Workspace,
    ) -> Result<WorkspaceStarted, WorkerError> {
        let site = record.site()?;
        let version = record.version.clone().ok_or(WorkerError::UnknownWorker)?;
        for _ in 0..START_ATTEMPTS {
            let project = record.project.as_mut().ok_or(WorkerError::UnknownWorker)?;
            let ports = [record.remote_port, project.gateway_port].map(|port| port.to_string());
            let args = [
                "workspace",
                &version,
                &ports[0],
                &ports[1],
                &workspace.project_id,
                &workspace.worker_id,
                &workspace.workspace_id,
                &workspace.cloud_url,
            ];
            let reply = self.run_script(&site, &args).await?;
            let running = match parse_workspace(&reply, &version) {
                Err(WorkerError::Remote(reason)) if reason == "port-busy" => None,
                other => Some(other?),
            };
            let fresh = || random_port(REMOTE_PORTS.0, REMOTE_PORTS.1);
            record.remote_port = running.map_or_else(fresh, |r| r.port);
            project.gateway_port = running.map_or_else(fresh, |r| r.gateway_port);
            let gateway_port = project.gateway_port;
            self.store.upsert(&record)?;
            if let Some(running) = running {
                return Ok(WorkspaceStarted {
                    gateway_port,
                    after_reboot: running.after_reboot,
                });
            }
        }
        Err(WorkerError::Remote("port-busy".into()))
    }
}
