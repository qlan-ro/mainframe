//! What a step does: the programs it runs and what it takes from their output.

use std::sync::Arc;
use std::time::Duration;

use mainframe_types::provider_setup::{ProviderAccount, ProviderSetupRun, SetupProvider};
use tokio::sync::Notify;

use super::ProviderSetup;
use super::outcome::{self, Ended};
use super::plan::plan;
use crate::cli_update::run::{OutputSink, RunLimits, RunOutcome};

const ACCOUNT_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(60);
const INSTALL_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// Output kept per install, in chars.
const OUTPUT_TAIL_CHARS: usize = 16_000;

impl ProviderSetup {
    pub(super) async fn install(
        self: &Arc<Self>,
        provider: SetupProvider,
        cancel: Arc<Notify>,
    ) -> Ended {
        let plan = plan(provider);
        if self.env.locate(plan.id).await.is_some() {
            return Ended::Succeeded;
        }
        // Private to the user, and gone with the installer once this returns.
        let dir = tempfile::Builder::new().prefix("mainframe-setup").tempdir();
        let dir = match dir {
            Ok(dir) => dir,
            Err(error) => {
                tracing::warn!(%error, "no folder for a provider installer");
                return outcome::no_folder(plan);
            }
        };
        let file = dir.path().join("install.sh");
        let output = self.output_sink(provider);
        let run = |command, timeout| {
            let limits = RunLimits {
                timeout,
                hold_stdin: false,
            };
            self.env
                .run(command, limits, output.clone(), cancel.clone())
        };
        let downloaded = run(plan.download(&file), DOWNLOAD_TIMEOUT).await;
        if downloaded != RunOutcome::Exited(Some(0)) {
            return outcome::not_downloaded(plan, &downloaded);
        }
        let installed = run(plan.install(&file), INSTALL_TIMEOUT).await;
        if installed != RunOutcome::Exited(Some(0)) {
            let status = self.update(provider, |_| {});
            let run = status.and_then(|status| status.run);
            let output = run.map(|run| run.output).unwrap_or_default();
            return outcome::not_installed(plan, &installed, &output);
        }
        match self.env.locate(plan.id).await {
            Some(_) => Ended::Succeeded,
            None => outcome::not_found(plan),
        }
    }

    pub(super) async fn sign_in(
        self: &Arc<Self>,
        provider: SetupProvider,
        cancel: Arc<Notify>,
    ) -> Ended {
        let plan = plan(provider);
        let Some(cli) = self.env.locate(plan.id).await else {
            return outcome::missing(plan);
        };
        let limits = RunLimits {
            timeout: SIGN_IN_TIMEOUT,
            hold_stdin: true,
        };
        let sink = self.page_sink(provider);
        let run = self.env.run(plan.sign_in(&cli.path), limits, sink, cancel);
        let ended = run.await;
        if ended != RunOutcome::Exited(Some(0)) {
            return outcome::not_signed_in(plan, &ended);
        }
        match self.account(provider, &cli.path).await {
            ProviderAccount::SignedOut => outcome::not_signed_in(plan, &ended),
            ProviderAccount::SignedIn | ProviderAccount::Unknown => Ended::Succeeded,
        }
    }

    /// Only the exit status counts: the CLIs print account details.
    pub(super) async fn account(
        &self,
        provider: SetupProvider,
        executable: &str,
    ) -> ProviderAccount {
        let limits = RunLimits {
            timeout: ACCOUNT_TIMEOUT,
            hold_stdin: false,
        };
        let command = plan(provider).account(executable);
        let ignore: OutputSink = Arc::new(|_| {});
        match self.env.run(command, limits, ignore, Arc::default()).await {
            RunOutcome::Exited(Some(0)) => ProviderAccount::SignedIn,
            RunOutcome::Exited(Some(_)) => ProviderAccount::SignedOut,
            _ => ProviderAccount::Unknown,
        }
    }

    fn on_line(
        self: &Arc<Self>,
        provider: SetupProvider,
        record: impl Fn(&mut ProviderSetupRun, &str) -> bool + Send + Sync + 'static,
    ) -> OutputSink {
        let setup = Arc::downgrade(self);
        Arc::new(move |line: String| {
            let Some(setup) = setup.upgrade() else {
                return;
            };
            let mut changed = false;
            let status = setup.update(provider, |status| {
                let run = status.run.as_mut();
                changed = run.is_some_and(|run| record(run, &line));
            });
            if let Some(status) = status.filter(|_| changed) {
                setup.env.emit(status);
            }
        })
    }

    fn output_sink(self: &Arc<Self>, provider: SetupProvider) -> OutputSink {
        self.on_line(provider, |run, line| {
            run.output.push_str(line);
            run.output.push('\n');
            run.output = crate::skills_cli::run::tail(&run.output, OUTPUT_TAIL_CHARS);
            true
        })
    }

    fn page_sink(self: &Arc<Self>, provider: SetupProvider) -> OutputSink {
        self.on_line(provider, move |run, line| {
            let page = plan(provider).sign_in_url(line);
            let found = run.sign_in_url.is_none() && page.is_some();
            run.sign_in_url = run.sign_in_url.take().or(page);
            found
        })
    }
}
