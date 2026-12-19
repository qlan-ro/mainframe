//! Install: check the login, then download, verify and copy the release only
//! when this version is not installed yet.

use std::time::Duration;

use super::error::WorkerError;
use super::ports::{HttpFailure, Ports};
use super::release::{pin_asset, release_api_url, verify_archive, Arch};
use super::remote::{failure_reason, parse_installed, parse_prepared, SCRIPT};
use super::service::Service;
use super::ssh::{classify_failure, script_args, upload_args};
use super::store::{random_hex, WorkerRecord};
use super::target::SshTarget;

const SCRIPT_TIMEOUT: Duration = Duration::from_secs(90);
const UPLOAD_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const METADATA_LIMIT: u64 = 1024 * 1024;

impl<P: Ports> Service<P> {
    pub(super) async fn install(
        &self,
        target: &SshTarget,
        record: &mut WorkerRecord,
    ) -> Result<(), WorkerError> {
        let version = self.version.clone();
        let prepared = parse_prepared(
            &self.run_script(target, &["prepare", &version]).await?,
            &version,
        )?;
        if !prepared.installed {
            let (archive, sha256) = self.download(prepared.arch).await?;
            let nonce = random_hex(32);
            self.upload(target, &nonce, archive).await?;
            let reply = self
                .run_script(target, &["install", &version, &sha256, &nonce])
                .await?;
            parse_installed(&reply, &version)?;
        }
        record.version = Some(version);
        self.store.upsert(record)
    }

    /// Runs one operation of the fixed worker script. A `fail` reply is
    /// returned for parsing; anything else from ssh maps to a fixed error.
    pub(super) async fn run_script(
        &self,
        target: &SshTarget,
        args: &[&str],
    ) -> Result<String, WorkerError> {
        self.run_fixed(target, SCRIPT, args, SCRIPT_TIMEOUT).await
    }

    pub(super) async fn run_fixed(
        &self,
        target: &SshTarget,
        script: &'static str,
        args: &[&str],
        timeout: Duration,
    ) -> Result<String, WorkerError> {
        let output = self
            .ports
            .ssh(
                script_args(target, args),
                script.as_bytes().to_vec(),
                timeout,
            )
            .await?;
        if output.success || failure_reason(&output.stdout).is_some() {
            Ok(output.stdout)
        } else {
            Err(classify_failure(&output.stderr))
        }
    }

    async fn download(&self, arch: Arch) -> Result<(Vec<u8>, String), WorkerError> {
        let metadata = self
            .ports
            .fetch_public(&release_api_url(&self.version), METADATA_LIMIT)
            .await
            .map_err(|failure| match failure {
                HttpFailure::NotFound => WorkerError::ReleaseNotFound(self.version.clone()),
                HttpFailure::Other => WorkerError::DownloadFailed,
            })?;
        let pinned = pin_asset(&metadata, &self.version, arch)?;
        let archive = self
            .ports
            .fetch_public(&pinned.url, pinned.size)
            .await
            .map_err(|_| WorkerError::DownloadFailed)?;
        verify_archive(&pinned, &archive)?;
        Ok((archive, pinned.sha256))
    }

    async fn upload(
        &self,
        target: &SshTarget,
        nonce: &str,
        archive: Vec<u8>,
    ) -> Result<(), WorkerError> {
        let output = self
            .ports
            .ssh(upload_args(target, nonce), archive, UPLOAD_TIMEOUT)
            .await?;
        if output.success {
            Ok(())
        } else {
            Err(classify_failure(&output.stderr))
        }
    }
}
