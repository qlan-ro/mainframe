//! Provider setup on a paired worker. Each call is a separate user action on a
//! worker this Mac already set up; the target always comes from the store.

use std::time::Duration;

use super::error::WorkerError;
use super::ports::Ports;
use super::providers::{parse_installed, parse_statuses, Provider, ProviderStatus, SCRIPT};
use super::service::Service;
use super::ssh::interactive_args;
use super::target::SshTarget;

const CHECK_TIMEOUT: Duration = Duration::from_secs(90);
const INSTALL_TIMEOUT: Duration = Duration::from_secs(10 * 60);

impl<P: Ports> Service<P> {
    pub async fn providers(&self, worker_id: &str) -> Result<Vec<ProviderStatus>, WorkerError> {
        let target = self.target_of(worker_id)?;
        let reply = self
            .run_fixed(&target, SCRIPT, &["check"], CHECK_TIMEOUT)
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
        let target = self.target_of(worker_id)?;
        let _op = self.provider_ops.lock().await;
        let reply = self
            .run_fixed(
                &target,
                SCRIPT,
                &["install", provider.id()],
                INSTALL_TIMEOUT,
            )
            .await?;
        parse_installed(&reply, provider)
    }

    /// The ssh arguments for the CLI's own sign-in, for a visible terminal.
    pub fn sign_in_args(
        &self,
        worker_id: &str,
        provider: Provider,
    ) -> Result<Vec<String>, WorkerError> {
        let target = self.target_of(worker_id)?;
        Ok(interactive_args(&target, provider.sign_in_command()))
    }

    fn target_of(&self, worker_id: &str) -> Result<SshTarget, WorkerError> {
        super::service::ensure_supported()?;
        SshTarget::parse(&self.store.get(worker_id)?.target)
    }
}
