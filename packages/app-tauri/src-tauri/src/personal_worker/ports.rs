//! The outside world the worker setup talks to: the ssh binary, GitHub and the
//! forwarded worker. Tests swap in fakes; [`SystemPorts`] is the real one.

use std::future::Future;
use std::process::Stdio;
use std::time::Duration;

use tokio::io::AsyncWriteExt;

use super::error::WorkerError;
use super::ssh::SSH_PROGRAM;

#[derive(Debug, Clone, Default)]
pub struct SshOutput {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HttpFailure {
    NotFound,
    Other,
}

/// The long-lived ssh connection that owns a forward.
pub trait Master: Send + 'static {
    fn pid(&self) -> Option<u32>;
    fn exited(&mut self) -> bool;
    fn wait(&mut self) -> impl Future<Output = ()> + Send;
    fn kill(&mut self) -> impl Future<Output = ()> + Send;
}

pub trait Ports: Send + Sync + 'static {
    type Master: Master;

    /// HTTPS GET to GitHub, following redirects, capped at `max_bytes`.
    fn fetch_public(
        &self,
        url: &str,
        max_bytes: u64,
    ) -> impl Future<Output = Result<Vec<u8>, HttpFailure>> + Send;
    /// Plain HTTP to this Mac's loopback forward, never through a proxy.
    fn local_request(
        &self,
        url: &str,
        post: bool,
    ) -> impl Future<Output = Result<Vec<u8>, HttpFailure>> + Send;
    fn ssh(
        &self,
        args: Vec<String>,
        stdin: Vec<u8>,
        timeout: Duration,
    ) -> impl Future<Output = Result<SshOutput, WorkerError>> + Send;
    fn spawn_master(&self, args: Vec<String>) -> Result<Self::Master, WorkerError>;
    fn pause(&self, duration: Duration) -> impl Future<Output = ()> + Send;
}

pub struct SystemPorts;

pub struct SystemMaster(tokio::process::Child);

impl Master for SystemMaster {
    fn pid(&self) -> Option<u32> {
        self.0.id()
    }

    fn exited(&mut self) -> bool {
        !matches!(self.0.try_wait(), Ok(None))
    }

    async fn wait(&mut self) {
        let _ = self.0.wait().await;
    }

    async fn kill(&mut self) {
        let _ = self.0.kill().await;
    }
}

fn agent(https_only: bool, timeout: Duration) -> ureq::Agent {
    let config = ureq::Agent::config_builder()
        .https_only(https_only)
        .timeout_global(Some(timeout))
        .user_agent("mainframe-desktop");
    let config = if https_only {
        config
    } else {
        config.proxy(None)
    };
    config.build().new_agent()
}

fn read(
    result: Result<ureq::http::Response<ureq::Body>, ureq::Error>,
    max: u64,
) -> Result<Vec<u8>, HttpFailure> {
    match result {
        Ok(mut response) => response
            .body_mut()
            .with_config()
            .limit(max)
            .read_to_vec()
            .map_err(|_| HttpFailure::Other),
        Err(ureq::Error::StatusCode(404)) => Err(HttpFailure::NotFound),
        Err(_) => Err(HttpFailure::Other),
    }
}

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, HttpFailure> + Send + 'static,
) -> Result<T, HttpFailure> {
    tokio::task::spawn_blocking(job)
        .await
        .unwrap_or(Err(HttpFailure::Other))
}

impl Ports for SystemPorts {
    type Master = SystemMaster;

    async fn fetch_public(&self, url: &str, max_bytes: u64) -> Result<Vec<u8>, HttpFailure> {
        let url = url.to_string();
        blocking(move || {
            let request = agent(true, Duration::from_secs(600))
                .get(&url)
                .header("Accept", "application/vnd.github+json")
                .call();
            read(request, max_bytes)
        })
        .await
    }

    async fn local_request(&self, url: &str, post: bool) -> Result<Vec<u8>, HttpFailure> {
        let url = url.to_string();
        blocking(move || {
            let agent = agent(false, Duration::from_secs(5));
            let response = if post {
                agent
                    .post(&url)
                    .header("Content-Type", "application/json")
                    .send("{}")
            } else {
                agent.get(&url).call()
            };
            read(response, 64 * 1024)
        })
        .await
    }

    async fn ssh(
        &self,
        args: Vec<String>,
        stdin: Vec<u8>,
        timeout: Duration,
    ) -> Result<SshOutput, WorkerError> {
        let mut child = tokio::process::Command::new(SSH_PROGRAM)
            .args(&args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|_| WorkerError::SshFailed)?;
        let mut input = child.stdin.take().ok_or(WorkerError::SshFailed)?;
        let writer = tokio::spawn(async move {
            let _ = input.write_all(&stdin).await;
        });
        let output = tokio::time::timeout(timeout, child.wait_with_output())
            .await
            .map_err(|_| WorkerError::SshFailed)?
            .map_err(|_| WorkerError::SshFailed)?;
        let _ = writer.await;
        Ok(SshOutput {
            success: output.status.success(),
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        })
    }

    fn spawn_master(&self, args: Vec<String>) -> Result<SystemMaster, WorkerError> {
        tokio::process::Command::new(SSH_PROGRAM)
            .args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map(SystemMaster)
            .map_err(|_| WorkerError::SshFailed)
    }

    async fn pause(&self, duration: Duration) {
        tokio::time::sleep(duration).await;
    }
}
