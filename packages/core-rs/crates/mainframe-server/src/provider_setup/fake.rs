//! A computer whose programs are all scripted.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use mainframe_types::BoxFuture;
use mainframe_types::events::DaemonEvent;
use mainframe_types::provider_setup::LocalProviderStatus;
use mainframe_types::sync::LockExt as _;
use tokio::sync::{Notify, broadcast};

use super::{Located, SetupEnv};
use crate::cli_update::install::CommandSpec;
use crate::cli_update::run::{OutputSink, RunLimits, RunOutcome};

pub(crate) const PAGE: &str = "https://claude.com/cai/oauth/authorize?state=x";

/// A computer where each step prints its lines and ends as told.
pub(crate) struct Computer {
    pub(crate) blocked: Option<&'static str>,
    pub(crate) installed: Mutex<bool>,
    pub(crate) signed_in: Mutex<bool>,
    pub(crate) download: RunOutcome,
    pub(crate) install: (&'static str, RunOutcome),
    pub(crate) installs_nothing: bool,
    /// `None` waits until the sign-in is cancelled.
    pub(crate) sign_in: Option<RunOutcome>,
    pub(crate) ran: Mutex<Vec<&'static str>>,
    pub(crate) installer: Mutex<Option<PathBuf>>,
    pub(crate) events: broadcast::Sender<DaemonEvent>,
}

impl Default for Computer {
    fn default() -> Self {
        Self {
            blocked: None,
            installed: Mutex::default(),
            signed_in: Mutex::default(),
            download: RunOutcome::Exited(Some(0)),
            install: ("Installing", RunOutcome::Exited(Some(0))),
            installs_nothing: false,
            sign_in: Some(RunOutcome::Exited(Some(0))),
            ran: Mutex::default(),
            installer: Mutex::default(),
            events: broadcast::channel(64).0,
        }
    }
}

impl Computer {
    pub(crate) fn with_cli() -> Self {
        Self {
            installed: Mutex::new(true),
            ..Self::default()
        }
    }

    pub(crate) fn ran(&self) -> Vec<&'static str> {
        self.ran.lock_recover().clone()
    }

    async fn step(&self, command: CommandSpec, sink: OutputSink, cancel: &Notify) -> RunOutcome {
        if command.args.iter().any(|arg| arg == "status") {
            return RunOutcome::Exited(Some(i32::from(!*self.signed_in.lock_recover())));
        }
        match command.program.as_str() {
            "curl" => {
                self.ran.lock_recover().push("download");
                self.download.clone()
            }
            "bash" | "sh" => {
                self.ran.lock_recover().push("install");
                *self.installer.lock_recover() = command.args.first().map(PathBuf::from);
                sink(self.install.0.into());
                let done = self.install.1 == RunOutcome::Exited(Some(0));
                *self.installed.lock_recover() = done && !self.installs_nothing;
                self.install.1.clone()
            }
            _ => {
                self.ran.lock_recover().push("sign-in");
                sink("Signing in as me@example.com".into());
                sink(format!("If the browser didn't open, visit: {PAGE}"));
                let Some(outcome) = &self.sign_in else {
                    cancel.notified().await;
                    return RunOutcome::Cancelled;
                };
                *self.signed_in.lock_recover() = *outcome == RunOutcome::Exited(Some(0));
                outcome.clone()
            }
        }
    }
}

impl SetupEnv for Computer {
    fn blocked(&self) -> Option<&'static str> {
        self.blocked
    }

    fn locate(&self, _provider: &'static str) -> BoxFuture<'_, Option<Located>> {
        let installed = *self.installed.lock_recover();
        let cli = Located {
            path: "/home/me/.local/bin/cli".into(),
            version: Some("2.1.0".into()),
        };
        Box::pin(async move { installed.then_some(cli) })
    }

    fn run(
        &self,
        command: CommandSpec,
        _limits: RunLimits,
        sink: OutputSink,
        cancel: Arc<Notify>,
    ) -> BoxFuture<'_, RunOutcome> {
        Box::pin(async move { self.step(command, sink, &cancel).await })
    }

    fn reload(&self, _provider: &'static str) -> BoxFuture<'_, ()> {
        self.ran.lock_recover().push("reload");
        Box::pin(async {})
    }

    fn emit(&self, status: LocalProviderStatus) {
        self.events
            .send(DaemonEvent::ProviderSetupUpdated { status })
            .unwrap();
    }

    fn now_ms(&self) -> i64 {
        1_000
    }
}
