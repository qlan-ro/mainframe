//! Install: check the login, then download, verify and copy the release only
//! when this version is not installed yet.

use std::time::Duration;

use super::error::WorkerError;
use super::ports::{HttpFailure, Ports};
use super::release::{pin_asset, release_api_url, verify_archive, Arch};
use super::remote::{failure_reason, parse_installed, parse_prepared, Prepared, SCRIPT};
use super::service::Service;
use super::site::Site;
use super::ssh::{classify_failure, script_args, upload_args};
use super::store::{random_hex, WorkerRecord};

const SCRIPT_TIMEOUT: Duration = Duration::from_secs(90);
const UPLOAD_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const METADATA_LIMIT: u64 = 1024 * 1024;

impl<P: Ports> Service<P> {
    pub(super) async fn install_release(
        &self,
        record: &mut WorkerRecord,
    ) -> Result<(), WorkerError> {
        let site = &record.site()?;
        let version = self.version.clone();
        let prepared = self.prepare(site).await?;
        if !prepared.installed {
            let (archive, sha256) = self.download(prepared.arch).await?;
            let nonce = random_hex(32);
            self.upload(site, &nonce, archive).await?;
            let reply = self
                .run_script(site, &["install", &version, &sha256, &nonce])
                .await?;
            parse_installed(&reply, &version)?;
        }
        record.version = Some(version);
        self.store.upsert(record)
    }

    /// Checks the login and the server, and makes the worker's folders.
    pub(super) async fn prepare(&self, site: &Site) -> Result<Prepared, WorkerError> {
        let reply = self.run_script(site, &["prepare", &self.version]).await?;
        parse_prepared(&reply, &self.version)
    }

    /// Runs one operation of the fixed worker script. A `fail` reply is
    /// returned for parsing; anything else from ssh maps to a fixed error.
    pub(super) async fn run_script(
        &self,
        site: &Site,
        args: &[&str],
    ) -> Result<String, WorkerError> {
        self.run_fixed(site, SCRIPT, args, SCRIPT_TIMEOUT).await
    }

    pub(super) async fn run_fixed(
        &self,
        site: &Site,
        script: &'static str,
        args: &[&str],
        timeout: Duration,
    ) -> Result<String, WorkerError> {
        let output = self
            .ports
            .ssh(
                script_args(&site.target, &site.script_args(args)),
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

    async fn upload(&self, site: &Site, nonce: &str, archive: Vec<u8>) -> Result<(), WorkerError> {
        let output = self
            .ports
            .ssh(upload_args(site, nonce), archive, UPLOAD_TIMEOUT)
            .await?;
        if output.success {
            Ok(())
        } else {
            Err(classify_failure(&output.stderr))
        }
    }
}
