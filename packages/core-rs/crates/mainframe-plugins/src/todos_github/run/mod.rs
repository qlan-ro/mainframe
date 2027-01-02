//! The sync-run driver: the only place in `todos_github` that calls the
//! `GitHubIssues` port. Reads the link, reconciles every eligible pair
//! through the pure `reconcile` module, and persists each pair's writes with
//! its rows of the run's report. One run per project at a time.

mod apply;
mod fetch;

use std::sync::LazyLock;

use dashmap::DashMap;
use dashmap::mapref::entry::Entry;
use mainframe_types::time::now_iso8601;

use crate::PluginError;
use crate::context::PluginContext;
use crate::github_port::{GitHubPortError, IssuePatch, RepoRef};
use crate::todos::repo as todos;
use crate::todos_github::labels::accepted_labels;
use crate::todos_github::reconcile::Reconciliation;
use crate::todos_github::store::{self, PairState};
use fetch::plan_pair;

const KEEP_RUNS: i64 = 10;

#[derive(Debug)]
pub enum RunError {
    AlreadyRunning,
    NotLinked,
    Failed(PluginError),
}

impl From<PluginError> for RunError {
    fn from(err: PluginError) -> Self {
        RunError::Failed(err)
    }
}

/// Why a run stopped before reaching every pair; stored as the run's
/// `failure_kind` and `failure_message`.
#[derive(Debug)]
pub(super) struct StopReason {
    kind: &'static str,
    message: String,
}

impl StopReason {
    fn new(kind: &'static str, message: impl ToString) -> Self {
        Self {
            kind,
            message: message.to_string(),
        }
    }
}

impl From<PluginError> for StopReason {
    fn from(err: PluginError) -> Self {
        Self::new("internal", err)
    }
}

/// Projects with a run in flight. A second `run_sync` for one of them is
/// refused rather than queued.
static RUNNING: LazyLock<DashMap<String, ()>> = LazyLock::new(DashMap::new);

/// Holds a project's entry in [`RUNNING`] and releases it on drop, so a run
/// whose request is cancelled mid-flight does not lock the project out.
struct RunSlot(String);

impl RunSlot {
    fn acquire(project_id: &str) -> Option<Self> {
        match RUNNING.entry(project_id.to_string()) {
            Entry::Occupied(_) => None,
            Entry::Vacant(slot) => {
                slot.insert(());
                Some(Self(project_id.to_string()))
            }
        }
    }
}

impl Drop for RunSlot {
    fn drop(&mut self) {
        RUNNING.remove(&self.0);
    }
}

pub(crate) async fn run_sync(
    ctx: &PluginContext,
    project_id: &str,
) -> Result<store::Run, RunError> {
    let Some(_slot) = RunSlot::acquire(project_id) else {
        return Err(RunError::AlreadyRunning);
    };
    run_sync_inner(ctx, project_id).await
}

/// Whether a run is in flight for the project (`GET /link`'s `running`).
pub fn is_running(project_id: &str) -> bool {
    RUNNING.contains_key(project_id)
}

async fn run_sync_inner(ctx: &PluginContext, project_id: &str) -> Result<store::Run, RunError> {
    let link = store::read_link(ctx, project_id)
        .await?
        .ok_or(RunError::NotLinked)?;
    let pairs = store::pairs_for_project(ctx, project_id).await?;
    let scope = RunScope {
        ctx,
        repo: RepoRef {
            owner: link.owner,
            repo: link.repo,
        },
        credential_label: link.credential_label,
        instance_id: link.instance_id,
    };
    let started_at = now_iso8601();
    let mut run = store::Run {
        id: nanoid::nanoid!(),
        project_id: project_id.to_string(),
        started_at: started_at.clone(),
        finished_at: started_at,
        pairs_reconciled: 0,
        reached: 0,
        total: pairs.len() as i64,
        failure_kind: Some("interrupted".to_string()),
        failure_message: Some("The sync had not finished when this report was saved.".to_string()),
    };
    let mut stop: Option<StopReason> = None;

    for pair in &pairs {
        run.reached += 1;
        match reconcile_pair(&scope, &run, pair).await {
            Ok(true) => run.pairs_reconciled += 1,
            Ok(false) => {}
            Err(reason) => {
                stop = Some(reason);
                break;
            }
        }
    }

    run.finished_at = now_iso8601();
    run.failure_kind = stop.as_ref().map(|reason| reason.kind.to_string());
    run.failure_message = stop.map(|reason| reason.message);
    store::finish_run(ctx, &scope.instance_id, &run, KEEP_RUNS).await?;
    Ok(run)
}

/// What every pair of one run shares.
struct RunScope<'a> {
    ctx: &'a PluginContext,
    repo: RepoRef,
    credential_label: String,
    instance_id: String,
}

/// One pair's reconcile-and-apply. `Ok(true)` reconciled cleanly, `Ok(false)`
/// was skipped (already unlinked, or newly marked errored/remotely-unlinked),
/// `Err` stops the whole run.
async fn reconcile_pair(
    scope: &RunScope<'_>,
    run: &store::Run,
    pair: &store::Pair,
) -> Result<bool, StopReason> {
    let ctx = scope.ctx;
    let mut progress = apply::PairProgress {
        baseline: fetch::baseline_of(pair),
        overwritten: false,
    };
    for _ in 0..3 {
        let Some((local, mut plan)) = plan_pair(
            ctx,
            &scope.repo,
            &scope.credential_label,
            pair,
            &mut progress.baseline,
        )
        .await?
        else {
            return Ok(false);
        };
        if let Some(patch) = apply::build_issue_patch(&plan.remote_writes) {
            if todos::fetch(ctx, &pair.todo_id).await?.as_ref() != Some(&local) {
                continue;
            }
            if let Err(err) = send_remote_writes(scope, pair, patch, &mut plan).await {
                return handle_port_error(ctx, pair, err).await;
            }
        }

        match apply::persist_pair(scope, run, pair, local, plan, progress).await? {
            apply::Outcome::Saved => return Ok(true),
            apply::Outcome::Changed(next) => progress = next,
            apply::Outcome::Unlinked => {
                return Err(StopReason::new(
                    "unlinked",
                    "The repository was unlinked during the sync.",
                ));
            }
        }
    }
    Err(StopReason::new(
        "changed",
        "The task kept changing. Sync again.",
    ))
}

/// Sends the plan's GitHub half, and leaves in its next baseline only the
/// labels and the close reason GitHub accepted.
async fn send_remote_writes(
    scope: &RunScope<'_>,
    pair: &store::Pair,
    patch: IssuePatch,
    plan: &mut Reconciliation,
) -> Result<(), GitHubPortError> {
    let number = pair.issue_number.unsigned_abs();
    let github = &scope.ctx.github;
    let issue = github
        .update_issue(&scope.repo, number, patch, &scope.credential_label)
        .await?;
    if let Some(sent) = &plan.remote_writes.labels {
        plan.next_baseline.labels = accepted_labels(sent, &issue.labels);
    }
    if plan.remote_writes.state.is_some() {
        plan.next_baseline.reason = issue.state_reason;
    }
    Ok(())
}

/// `NotFound`/`Moved`, `Request` and `UnexpectedResponse` are per-pair
/// failures the run survives; everything else (auth, rate limiting, network,
/// capability unavailable) stops the run so unreached pairs and
/// already-written baselines stay put.
async fn handle_port_error(
    ctx: &PluginContext,
    pair: &store::Pair,
    err: GitHubPortError,
) -> Result<bool, StopReason> {
    let state = match err {
        GitHubPortError::NotFound | GitHubPortError::Moved => PairState::RemotelyUnlinked,
        GitHubPortError::Request { .. } | GitHubPortError::UnexpectedResponse(_) => {
            PairState::Errored
        }
        GitHubPortError::Auth(_) => return Err(StopReason::new("auth", err)),
        GitHubPortError::RateLimited { .. } => return Err(StopReason::new("rate_limited", err)),
        GitHubPortError::Network(_) => return Err(StopReason::new("network", err)),
        GitHubPortError::Unavailable(_) => return Err(StopReason::new("unavailable", err)),
    };
    store::set_pair_state(ctx, &pair.todo_id, state, Some(&err.to_string())).await?;
    Ok(false)
}
