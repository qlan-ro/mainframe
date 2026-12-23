//! Provider setup on an installed worker. Each call is a separate user action on a
//! worker this Mac already set up; the target always comes from the store.

use std::time::Duration;

use super::error::WorkerError;
use super::ports::Ports;
use super::providers::{parse_installed, parse_statuses, Provider, ProviderStatus, SCRIPT};
use super::service::Service;
use super::site::Site;
use super::ssh::interactive_args;

const CHECK_TIMEOUT: Duration = Duration::from_secs(90);
const INSTALL_TIMEOUT: Duration = Duration::from_secs(10 * 60);

impl<P: Ports> Service<P> {
    pub async fn providers(&self, worker_id: &str) -> Result<Vec<ProviderStatus>, WorkerError> {
        let site = self.site_of(worker_id)?;
        let reply = self
            .run_fixed(&site, SCRIPT, &["check"], CHECK_TIMEOUT)
            .await?;
        parse_statuses(&reply)
    }

    /// Runs the provider's official installer in the worker's login, then
    /// reports the CLI. A CLI that is already there is left alone.
    pub async fn install_provider(
        &self,
        worker_id: &str,
        provider: Provider,
    ) -> Result<ProviderStatus, WorkerError> {
        let site = self.site_of(worker_id)?;
        let _op = self.provider_ops.lock().await;
        let reply = self
            .run_fixed(&site, SCRIPT, &["install", provider.id()], INSTALL_TIMEOUT)
            .await?;
        parse_installed(&reply, provider)
    }

    /// The ssh arguments for the CLI's own sign-in, for a visible terminal.
    pub fn sign_in_args(
        &self,
        worker_id: &str,
        provider: Provider,
    ) -> Result<Vec<String>, WorkerError> {
        let site = self.site_of(worker_id)?;
        let command = provider.sign_in_command(&site);
        Ok(interactive_args(&site.target, &command))
    }

    fn site_of(&self, worker_id: &str) -> Result<Site, WorkerError> {
        super::service::ensure_supported()?;
        self.store.get(worker_id)?.site()
    }
}
