//! Connect: start (or find) the worker, prove the server's loopback port
//! belongs to it, forward that port to this Mac's loopback through a
//! supervised ssh master, and check the same process answers there.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Deserialize;

use super::error::WorkerError;
use super::ports::{Master, Ports};
use super::remote::{parse_running, Running};
use super::service::{Connection, PairingCode, Service, REMOTE_PORTS};
use super::ssh::{check_args, forward_args, master_args};
use super::store::{random_hex, random_port, WorkerRecord};
use super::target::SshTarget;

const START_ATTEMPTS: usize = 3;
const FORWARD_ATTEMPTS: usize = 5;
const LOCAL_PORTS: (u16, u16) = (49152, 65000);
const MASTER_POLLS: usize = 80;
const POLL: Duration = Duration::from_millis(250);
const CHECK_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Deserialize)]
struct Health {
    pid: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairReply {
    data: PairData,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairData {
    pairing_code: String,
}

impl<P: Ports> Service<P> {
    pub(super) async fn connect(
        &self,
        target: &SshTarget,
        record: &mut WorkerRecord,
    ) -> Result<Connection, WorkerError> {
        self.sessions.stop(&record.id).await;
        let version = record.version.clone().ok_or(WorkerError::UnknownWorker)?;
        let running = self.start_remote(target, record, &version).await?;
        let control_dir = self.control_dir()?;
        let control = control_dir.join("c");
        let mut master = match self.open_master(target, &control).await {
            Ok(master) => master,
            Err(err) => return Err(discard_dir(&control_dir, err)),
        };
        match self.forward(target, record, &control, running).await {
            Ok(base_url) => {
                self.sessions
                    .adopt(&record.id, base_url.clone(), master, control_dir);
                Ok(Connection {
                    worker_id: record.id.clone(),
                    label: record.label.clone(),
                    base_url,
                })
            }
            Err(err) => {
                master.kill().await;
                Err(discard_dir(&control_dir, err))
            }
        }
    }

    /// Starts the daemon unless ours already runs. A port another program
    /// holds is replaced by a new random one; nothing else is retried.
    async fn start_remote(
        &self,
        target: &SshTarget,
        record: &mut WorkerRecord,
        version: &str,
    ) -> Result<Running, WorkerError> {
        for _ in 0..START_ATTEMPTS {
            let port = record.remote_port.to_string();
            let reply = self.run_script(target, &["start", version, &port]).await?;
            match parse_running(&reply, version) {
                Ok(running) => {
                    if running.port != record.remote_port {
                        record.remote_port = running.port;
                        self.store.upsert(record)?;
                    }
                    return Ok(running);
                }
                Err(WorkerError::Remote(reason)) if reason == "port-busy" => {
                    record.remote_port = random_port(REMOTE_PORTS.0, REMOTE_PORTS.1);
                    self.store.upsert(record)?;
                }
                Err(err) => return Err(err),
            }
        }
        Err(WorkerError::Remote("port-busy".into()))
    }

    fn control_dir(&self) -> Result<PathBuf, WorkerError> {
        let dir = self.control_root.join(format!("mfw-{}", random_hex(6)));
        let mut builder = std::fs::DirBuilder::new();
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
        builder
            .create(&dir)
            .map_err(|_| WorkerError::ForwardFailed)?;
        Ok(dir)
    }

    async fn open_master(
        &self,
        target: &SshTarget,
        control: &Path,
    ) -> Result<P::Master, WorkerError> {
        let mut master = self.ports.spawn_master(master_args(target, control))?;
        for _ in 0..MASTER_POLLS {
            if master.exited() {
                return Err(WorkerError::SshFailed);
            }
            let check = self
                .ports
                .ssh(check_args(target, control), Vec::new(), CHECK_TIMEOUT)
                .await?;
            if check.success {
                return Ok(master);
            }
            self.ports.pause(POLL).await;
        }
        master.kill().await;
        Err(WorkerError::SshFailed)
    }

    /// Binds a loopback port on this Mac through the master, then requires
    /// `/health` there to report the process the server just vouched for.
    async fn forward(
        &self,
        target: &SshTarget,
        record: &mut WorkerRecord,
        control: &Path,
        running: Running,
    ) -> Result<String, WorkerError> {
        let preferred = record.local_port.into_iter();
        let fresh = std::iter::repeat_with(|| random_port(LOCAL_PORTS.0, LOCAL_PORTS.1));
        for local in preferred.chain(fresh).take(FORWARD_ATTEMPTS) {
            let args = forward_args(target, control, local, running.port);
            if !self
                .ports
                .ssh(args, Vec::new(), CHECK_TIMEOUT)
                .await?
                .success
            {
                continue;
            }
            let base_url = format!("http://127.0.0.1:{local}");
            self.verify_health(&base_url, running.pid).await?;
            if record.local_port != Some(local) {
                record.local_port = Some(local);
                self.store.upsert(record)?;
            }
            return Ok(base_url);
        }
        Err(WorkerError::ForwardFailed)
    }

    async fn verify_health(&self, base_url: &str, pid: u32) -> Result<(), WorkerError> {
        for _ in 0..5 {
            if let Ok(body) = self
                .ports
                .local_request(&format!("{base_url}/health"), false)
                .await
            {
                let health: Health =
                    serde_json::from_slice(&body).map_err(|_| WorkerError::ListenerNotVerified)?;
                return if health.pid == pid {
                    Ok(())
                } else {
                    Err(WorkerError::ListenerNotVerified)
                };
            }
            self.ports.pause(POLL).await;
        }
        Err(WorkerError::WorkerUnreachable)
    }

    pub(super) async fn pairing_code(&self, base_url: &str) -> Result<PairingCode, WorkerError> {
        let body = self
            .ports
            .local_request(&format!("{base_url}/api/auth/pair"), true)
            .await
            .map_err(|_| WorkerError::PairingFailed)?;
        let code = serde_json::from_slice::<PairReply>(&body)
            .map_err(|_| WorkerError::PairingFailed)?
            .data
            .pairing_code;
        let valid = code.len() == 6
            && code
                .bytes()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit());
        valid
            .then_some(PairingCode(code))
            .ok_or(WorkerError::PairingFailed)
    }
}

fn discard_dir(dir: &Path, err: WorkerError) -> WorkerError {
    let _ = std::fs::remove_dir_all(dir);
    err
}
