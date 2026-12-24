//! Connect: start (or find) the worker, prove the server's loopback port
//! belongs to it, forward that port to this Mac's loopback through a
//! supervised ssh master, and check the same process answers there and
//! requires authentication from loopback callers too.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Deserialize;

use super::error::WorkerError;
use super::ports::{Master, Ports};
use super::remote::{parse_pairing_code, parse_running, Running};
use super::service::{Connection, PairingCode, Service, REMOTE_PORTS};
use super::site::Site;
use super::ssh::{check_args, forward_args, master_args};
use super::store::{random_hex, random_port, WorkerRecord};
use super::target::SshTarget;

pub(super) const START_ATTEMPTS: usize = 3;
const FORWARD_ATTEMPTS: usize = 5;
const LOCAL_PORTS: (u16, u16) = (49152, 65000);
const MASTER_POLLS: usize = 80;
const POLL: Duration = Duration::from_millis(250);
const CHECK_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Health {
    pid: u32,
    version: String,
    #[serde(default)]
    strict_auth: bool,
}

/// A verified forward and the server pid that answered through it.
pub(super) struct Connected {
    pub connection: Connection,
    pub pid: u32,
}

impl<P: Ports> Service<P> {
    pub(super) async fn connect(
        &self,
        record: &mut WorkerRecord,
    ) -> Result<Connected, WorkerError> {
        let site = record.site()?;
        let target = &site.target;
        self.sessions.stop(&record.id).await;
        let version = record.version.clone().ok_or(WorkerError::UnknownWorker)?;
        let running = self.start_remote(&site, record, &version).await?;
        let control_dir = self.control_dir()?;
        let control = control_dir.join("c");
        let mut master = match self.open_master(target, &control).await {
            Ok(master) => master,
            Err(err) => return Err(discard_dir(&control_dir, err)),
        };
        match self.forward(target, record, &control, &running).await {
            Ok(base_url) => {
                self.sessions
                    .adopt(&record.id, base_url.clone(), master, control_dir);
                let connection = Connection {
                    worker_id: record.id.clone(),
                    label: record.label.clone(),
                    base_url,
                    after_reboot: running.after_reboot,
                };
                Ok(Connected {
                    connection,
                    pid: running.pid,
                })
            }
            Err(err) => {
                master.kill().await;
                Err(discard_dir(&control_dir, err))
            }
        }
    }

    /// Starts the daemon unless ours already runs this release or a newer one,
    /// and records the release that serves. A port another program
    /// holds is replaced by a new random one; nothing else is retried.
    async fn start_remote(
        &self,
        site: &Site,
        record: &mut WorkerRecord,
        version: &str,
    ) -> Result<Running, WorkerError> {
        for _ in 0..START_ATTEMPTS {
            let port = record.remote_port.to_string();
            let mut args = vec!["start", version, &port];
            args.extend(record.cloud_url.as_deref());
            let reply = self.run_script(site, &args).await?;
            match parse_running(&reply, version) {
                Ok(running) => {
                    let serves = record.version.as_ref() == Some(&running.release);
                    if running.port != record.remote_port || !serves {
                        record.remote_port = running.port;
                        record.version = Some(running.release.clone());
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
    /// `/health` there to report the process and release the server just
    /// vouched for, running in strict mode. An older worker is never reused.
    async fn forward(
        &self,
        target: &SshTarget,
        record: &mut WorkerRecord,
        control: &Path,
        running: &Running,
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
            self.verify_health(&base_url, running).await?;
            if record.local_port != Some(local) {
                record.local_port = Some(local);
                self.store.upsert(record)?;
            }
            return Ok(base_url);
        }
        Err(WorkerError::ForwardFailed)
    }

    async fn verify_health(&self, base_url: &str, running: &Running) -> Result<(), WorkerError> {
        for _ in 0..5 {
            if let Ok(body) = self.ports.local_get(&format!("{base_url}/health")).await {
                let health: Health =
                    serde_json::from_slice(&body).map_err(|_| WorkerError::ListenerNotVerified)?;
                let ours = health.pid == running.pid && health.version == running.release;
                return match (ours, health.strict_auth) {
                    (false, _) => Err(WorkerError::ListenerNotVerified),
                    (true, false) => Err(WorkerError::InsecureWorker),
                    (true, true) => Ok(()),
                };
            }
            self.ports.pause(POLL).await;
        }
        Err(WorkerError::WorkerUnreachable)
    }

    /// Mints the first pairing code on the server over the verified SSH
    /// session, from the process `pid` that passed [`Self::verify_health`].
    pub(super) async fn pairing_code(
        &self,
        site: &Site,
        pid: u32,
    ) -> Result<PairingCode, WorkerError> {
        let reply = self.run_script(site, &["pair", &pid.to_string()]).await?;
        parse_pairing_code(&reply, &self.version).map(PairingCode)
    }
}

fn discard_dir(dir: &Path, err: WorkerError) -> WorkerError {
    let _ = std::fs::remove_dir_all(dir);
    err
}
