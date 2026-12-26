//! Installing Claude Code and Codex on the daemon's own computer, and signing
//! in to them, for a first run with neither. A step is started by the owner's
//! app alone (`routes/provider_setup.rs`), runs in the background as the user
//! and never as the administrator, and reports each change as
//! `provider.setup.updated`. A sign-in is the CLI's own: it opens the browser
//! and keeps the result itself. What it prints stays here, but for its page,
//! which only the owner's app gets.

mod env;
#[cfg(test)]
pub(crate) mod fake;
mod outcome;
mod plan;
mod steps;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use mainframe_types::provider_setup::{
    LocalProviderStatus, ProviderAccount, ProviderSetupRun, ProviderSetupState, ProviderSetupStep,
    SetupProvider,
};
use mainframe_types::sync::LockExt as _;
use tokio::sync::Notify;

pub use env::{Located, SetupEnv};
use outcome::Ended;
use plan::{PROVIDERS, plan};

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SetupError {
    #[error("{0}")]
    Blocked(&'static str),
    #[error("{0} is still being set up.")]
    Busy(&'static str),
    #[error(
        "This sign-in was started by another device or an earlier pairing, so it can’t be cancelled here."
    )]
    NotYours,
}

/// Who may read a sign-in page and cancel the sign-in: only the client that started it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SetupClient {
    /// The app on this computer, by its own token.
    App,
    /// A pairing of a device on a strict daemon. Pairing the device again starts another one.
    Pairing { device_id: String, epoch: i64 },
}

struct Slot {
    /// What everyone may see, so never with the sign-in page.
    status: LocalProviderStatus,
    sign_in_url: Option<String>,
    started_by: Option<SetupClient>,
    cancel: Arc<Notify>,
}

pub struct ProviderSetup {
    env: Arc<dyn SetupEnv>,
    slots: Mutex<HashMap<SetupProvider, Slot>>,
}

fn is_running(status: &LocalProviderStatus) -> bool {
    let run = status.run.as_ref();
    run.is_some_and(|run| run.state == ProviderSetupState::Running)
}

impl ProviderSetup {
    pub fn new(env: Arc<dyn SetupEnv>) -> Self {
        let slot = |provider| {
            let plan = plan(provider);
            let status = LocalProviderStatus {
                provider,
                installed: false,
                version: None,
                account: ProviderAccount::Unknown,
                blocked: env.blocked().map(str::to_owned),
                install_command: plan.install_text(),
                sign_in_command: plan.sign_in_text(),
                docs_url: plan.docs_url.to_owned(),
                run: None,
            };
            let slot = Slot {
                status,
                sign_in_url: None,
                started_by: None,
                cancel: Arc::default(),
            };
            (provider, slot)
        };
        let slots = Mutex::new(PROVIDERS.into_iter().map(slot).collect());
        Self { env, slots }
    }

    /// The setup over the daemon's registry, settings, `PATH` and websocket.
    pub fn for_daemon(
        core: &crate::ctx::CoreCtx,
        cli_updates: Arc<crate::cli_update::CliUpdateManager>,
    ) -> Arc<Self> {
        Arc::new(Self::new(Arc::new(env::DaemonSetupEnv {
            db: core.db.clone(),
            registry: core.adapter_registry.clone(),
            resolved_path: core.resolved_path.clone(),
            broadcast: core.broadcast.clone(),
            cli_updates,
            personal_worker: core.personal_worker,
        })))
    }

    /// Both providers as they are on this computer now.
    pub async fn list(&self) -> Vec<LocalProviderStatus> {
        let mut statuses = Vec::new();
        for provider in PROVIDERS {
            self.probe(provider).await;
            statuses.extend(self.update(provider, |_| {}));
        }
        statuses
    }

    /// [`Self::list`] with the page of each sign-in that `client` started.
    pub async fn list_for(&self, client: &SetupClient) -> Vec<LocalProviderStatus> {
        let mut statuses = self.list().await;
        let slots = self.slots.lock_recover();
        for status in statuses.iter_mut().filter(|status| is_running(status)) {
            let slot = slots.get(&status.provider);
            let slot = slot.filter(|slot| slot.started_by.as_ref() == Some(client));
            let page = slot.and_then(|slot| slot.sign_in_url.clone());
            if let Some(run) = &mut status.run {
                run.sign_in_url = page;
            }
        }
        statuses
    }

    /// Starts `step` in the background. Returns the status with it running.
    pub fn start(
        self: &Arc<Self>,
        provider: SetupProvider,
        step: ProviderSetupStep,
        client: SetupClient,
    ) -> Result<LocalProviderStatus, SetupError> {
        if let Some(reason) = self.env.blocked() {
            return Err(SetupError::Blocked(reason));
        }
        let busy = SetupError::Busy(plan(provider).name);
        let (status, cancel) = {
            let mut slots = self.slots.lock_recover();
            let slot = slots.get_mut(&provider).ok_or(busy.clone())?;
            if is_running(&slot.status) {
                return Err(busy);
            }
            // A fresh one, so a cancel of an earlier step never ends this one.
            slot.cancel = Arc::default();
            slot.started_by = Some(client);
            slot.sign_in_url = None;
            slot.status.run = Some(ProviderSetupRun {
                step,
                state: ProviderSetupState::Running,
                output: String::new(),
                sign_in_url: None,
                started_at: self.env.now_ms(),
                finished_at: None,
                error: None,
            });
            (slot.status.clone(), slot.cancel.clone())
        };
        tracing::info!(provider = ?provider, step = ?step, "provider setup started");
        self.env.emit(status.clone());
        let setup = self.clone();
        tokio::spawn(async move {
            let ended = match step {
                ProviderSetupStep::Install => setup.install(provider, cancel).await,
                ProviderSetupStep::SignIn => setup.sign_in(provider, cancel).await,
            };
            setup.finish(provider, ended).await;
        });
        Ok(status)
    }

    /// Ends a sign-in under way; its end arrives as `provider.setup.updated`.
    /// An install is left to finish.
    pub fn cancel_sign_in(
        &self,
        provider: SetupProvider,
        client: &SetupClient,
    ) -> Result<Option<LocalProviderStatus>, SetupError> {
        let slots = self.slots.lock_recover();
        let Some(slot) = slots.get(&provider) else {
            return Ok(None);
        };
        let signing_in = |run: &ProviderSetupRun| run.step == ProviderSetupStep::SignIn;
        if is_running(&slot.status) && slot.status.run.as_ref().is_some_and(signing_in) {
            if slot.started_by.as_ref() != Some(client) {
                return Err(SetupError::NotYours);
            }
            slot.cancel.notify_one();
        }
        Ok(Some(slot.status.clone()))
    }

    async fn finish(&self, provider: SetupProvider, ended: Ended) {
        self.probe(provider).await;
        if ended == Ended::Succeeded {
            self.env.reload(plan(provider).id).await;
        }
        let now = self.env.now_ms();
        let status = self.update(provider, |status| {
            if let Some(run) = &mut status.run {
                ended.settle(run, now);
            }
        });
        if let Some(slot) = self.slots.lock_recover().get_mut(&provider) {
            slot.sign_in_url = None;
        }
        if let Some(status) = status {
            let run = status.run.as_ref();
            tracing::info!(provider = ?provider, state = ?run.map(|run| run.state), "provider setup ended");
            self.env.emit(status);
        }
    }

    fn found_page(&self, provider: SetupProvider, page: String) {
        if let Some(slot) = self.slots.lock_recover().get_mut(&provider)
            && is_running(&slot.status)
        {
            slot.sign_in_url.get_or_insert(page);
        }
    }

    async fn probe(&self, provider: SetupProvider) {
        let located = self.env.locate(plan(provider).id).await;
        let account = match &located {
            Some(cli) => self.account(provider, &cli.path).await,
            None => ProviderAccount::Unknown,
        };
        self.update(provider, |status| {
            status.installed = located.is_some();
            status.version = located.and_then(|cli| cli.version);
            status.account = account;
        });
    }

    fn update(
        &self,
        provider: SetupProvider,
        change: impl FnOnce(&mut LocalProviderStatus),
    ) -> Option<LocalProviderStatus> {
        let mut slots = self.slots.lock_recover();
        let slot = slots.get_mut(&provider)?;
        change(&mut slot.status);
        Some(slot.status.clone())
    }
}
