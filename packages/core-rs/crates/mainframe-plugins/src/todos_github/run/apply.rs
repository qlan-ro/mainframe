//! Writes a reconciliation's two output halves: the local side goes straight
//! to the `todos` table (never through the touch map, so an inbound sync
//! write never reads as a fresh local edit — D3/AC15) and the remote side
//! becomes a single `IssuePatch`.

use rusqlite::Connection;
use rusqlite::types::Value as SqlValue;

use crate::PluginError;
use crate::context::PluginContext;
use crate::github_port::{IssuePatch, IssueState};
use crate::todos::types::{DROP_OLD_REASON, Todo};
use crate::todos_github::reconcile::{LocalWrites, Reconciliation, RemoteWrites, ReportRowDraft};
use crate::todos_github::store::{self, PairState};

/// Advances `updated_at` whenever anything is written, even a labels-only
/// change, but never stamps the touch map — that would make this run's own
/// inbound write look like a local edit on the next run.
fn apply_local_writes(
    db: &Connection,
    todo_id: &str,
    writes: &LocalWrites,
    now: &str,
) -> Result<(), PluginError> {
    let mut sets = vec!["updated_at = ?"];
    let mut values = vec![SqlValue::Text(now.to_string())];
    let mut set = |column: &'static str, value: Option<String>| {
        sets.push(column);
        values.push(value.map_or(SqlValue::Null, SqlValue::Text));
    };
    if let Some(title) = &writes.title {
        set("title = ?", Some(title.clone()));
    }
    if let Some(body) = &writes.body {
        set("body = ?", Some(body.clone()));
    }
    if let Some(status) = &writes.status {
        set("status = ?", Some(status.clone()));
        let reason = writes.resolution.as_ref();
        set(
            "resolution = ?",
            reason.map(|reason| reason.as_str().to_owned()),
        );
    }
    if let Some(labels) = &writes.labels {
        set("labels = ?", Some(serde_json::to_string(labels)?));
    }
    if writes.status.as_deref() == Some("done") && writes.resolution.is_none() {
        sets.push(DROP_OLD_REASON);
    }
    if sets.len() == 1 {
        return Ok(());
    }
    values.push(SqlValue::Text(todo_id.to_string()));
    let sql = format!("UPDATE todos SET {} WHERE id = ?", sets.join(", "));
    db.execute(&sql, rusqlite::params_from_iter(values))?;
    Ok(())
}

/// `None` when the reconcile plan asked for no outbound write at all, so the
/// caller can skip the GitHub call entirely.
pub(super) fn build_issue_patch(writes: &RemoteWrites) -> Option<IssuePatch> {
    if writes.title.is_none()
        && writes.body.is_none()
        && writes.state.is_none()
        && writes.labels.is_none()
    {
        return None;
    }
    Some(IssuePatch {
        title: writes.title.clone(),
        body: writes.body.clone(),
        labels: writes.labels.clone(),
        state: writes.state.as_deref().map(|state| match state {
            "closed" => IssueState::Closed,
            _ => IssueState::Open,
        }),
        state_reason: writes.reason,
    })
}

/// The write half of a pair's sync, run after any outbound GitHub PATCH has
/// already succeeded: the local writes, the new baseline, the pair's resting
/// state and the report of what was replaced, in one transaction. The state
/// reflects only the *last* run (a clean run clears any earlier
/// `errored`/`remotely-unlinked` mark). When the link was deleted while the
/// run was in flight nothing is written and this returns `false`.
pub(super) async fn persist_pair(
    ctx: &PluginContext,
    instance_id: &str,
    run: store::Run,
    pair: &store::Pair,
    local: &Todo,
    plan: Reconciliation,
) -> Result<bool, PluginError> {
    let pair_state = if plan.report_rows.is_empty() {
        PairState::Clean
    } else {
        PairState::Overwritten
    };
    let report_rows = report_rows(&run.id, pair, local, plan.report_rows);
    let (local_writes, baseline) = (plan.local_writes, plan.next_baseline);
    let (instance_id, todo_id) = (instance_id.to_string(), pair.todo_id.clone());
    ctx.db()?
        .call_mut(move |db| {
            let transaction = db.transaction()?;
            if !store::is_linked_in(&transaction, &run.project_id, &instance_id)? {
                return Ok(false);
            }
            let now = &run.finished_at;
            apply_local_writes(&transaction, &todo_id, &local_writes, now)?;
            store::write_baseline_in(&transaction, &todo_id, &baseline, now)?;
            store::set_pair_state_in(&transaction, &todo_id, pair_state, None)?;
            store::save_report_rows_in(&transaction, &run, &report_rows)?;
            transaction.commit()?;
            Ok(true)
        })
        .await
}

fn report_rows(
    run_id: &str,
    pair: &store::Pair,
    local: &Todo,
    drafts: Vec<ReportRowDraft>,
) -> Vec<store::ReportRow> {
    drafts
        .into_iter()
        .map(|row| store::ReportRow {
            id: nanoid::nanoid!(),
            run_id: run_id.to_string(),
            todo_id: pair.todo_id.clone(),
            todo_number: local.number,
            todo_title: local.title.clone(),
            issue_number: pair.issue_number,
            field: row.field.to_string(),
            winner: row.winner.to_string(),
            rule: row.rule.to_string(),
            local_at: row.local_at,
            remote_at: row.remote_at,
            remote_coarse: row.remote_coarse,
            winning_value: row.winning_value,
            replaced_value: row.replaced_value,
        })
        .collect()
}
