//! Reads the local task row and decides whether a dispute is even possible
//! before spending an extra GitHub call: `issue_field_times` only matters when
//! both sides moved a dated field since the baseline.

use crate::PluginError;
use crate::context::PluginContext;
use crate::github_port::{IssueFieldTimes, RepoRef};
use crate::todos::repo;
use crate::todos::types::Todo;
use crate::todos_github::reconcile::{self, Reconciliation, TouchTimes};
use crate::todos_github::{store, touch};

use super::{StopReason, handle_port_error};

/// The read-and-reconcile half of a pair's sync: fetches the local row with
/// its touch times, the issue, and (only when a dispute is possible) the
/// issue's field times, then runs the pure `reconcile` step. `Ok(None)` covers both "nothing to do"
/// (the todo is gone) and a per-pair port error already recorded by
/// `handle_port_error`; an `Err` is a stop-worthy failure for the whole run.
pub(super) async fn plan_pair(
    ctx: &PluginContext,
    repo: &RepoRef,
    credential_label: &str,
    pair: &store::Pair,
) -> Result<Option<(Todo, Reconciliation)>, StopReason> {
    let Some((local, touched)) = read_task(ctx, &pair.todo_id).await? else {
        return Ok(None);
    };
    let issue_number = pair.issue_number.unsigned_abs();

    let issue = match ctx
        .github
        .get_issue(repo, issue_number, credential_label)
        .await
    {
        Ok(issue) => issue,
        Err(err) => return handle_port_error(ctx, pair, err).await.map(|_| None),
    };

    let task = reconcile::LocalTask {
        title: local.title.clone(),
        body: local.body.clone(),
        status: local.status.clone(),
        labels: local.labels.clone(),
    };
    let mut remote = reconcile::RemoteIssueView {
        title: issue.title,
        body: issue.body,
        state: issue.state,
        labels: issue.labels,
        updated_at: issue.updated_at,
        title_at: None,
        state_at: None,
    };
    let baseline = pair.baseline();

    if reconcile::needs_field_times(&task, &remote, &baseline) {
        let IssueFieldTimes { title_at, state_at } = match ctx
            .github
            .issue_field_times(repo, issue_number, credential_label)
            .await
        {
            Ok(times) => times,
            Err(err) => return handle_port_error(ctx, pair, err).await.map(|_| None),
        };
        remote.title_at = title_at;
        remote.state_at = state_at;
    }

    let plan = reconcile::reconcile(&task, &remote, &baseline, &touched);
    Ok(Some((local, plan)))
}

/// The task with the touch times of that same version of it.
async fn read_task(
    ctx: &PluginContext,
    todo_id: &str,
) -> Result<Option<(Todo, TouchTimes)>, PluginError> {
    let todo_id = todo_id.to_string();
    ctx.db()?
        .call(move |db| {
            let Some(local) = repo::fetch_in(db, &todo_id)? else {
                return Ok(None);
            };
            Ok(Some((local, touch::touch_times(db, &todo_id)?)))
        })
        .await
}
