//! Writes a reconciliation's two output halves: the local side goes straight
//! to the `todos` table (never through the touch map, so an inbound sync
//! write never reads as a fresh local edit — D3/AC15) and the remote side
//! becomes a single `IssuePatch`.

use mainframe_db::sql_types::query_opt;
use rusqlite::Connection;
use rusqlite::types::Value as SqlValue;

use crate::PluginError;
use crate::context::PluginContext;
use crate::github_port::{IssuePatch, IssueState};
use crate::todos::repo::fetch_in;
use crate::todos::types::Todo;
use crate::todos_github::labels::{keep_workflow_labels, syncable_labels};
use crate::todos_github::reconcile::{
    LocalWrites, Reconciliation, RemoteWrites, ReportRowDraft, merge_label_sets,
};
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
    let mut set = |column: &'static str, value: String| {
        sets.push(column);
        values.push(SqlValue::Text(value));
    };
    if let Some(title) = &writes.title {
        set("title = ?", title.clone());
    }
    if let Some(body) = &writes.body {
        set("body = ?", body.clone());
    }
    if let Some(status) = &writes.status {
        set("status = ?", status.as_str().to_string());
    }
    if let Some(labels) = &writes.labels {
        set("labels = ?", serde_json::to_string(labels)?);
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
    let closing = writes.state == Some(IssueState::Closed);
    Some(IssuePatch {
        title: writes.title.clone(),
        body: writes.body.clone(),
        labels: writes.labels.clone(),
        state: writes.state,
        state_reason: closing.then(|| "completed".to_string()),
    })
}

/// Whether `current` is still the pairing the run read: unpairing, unlinking
/// or re-pairing during the run ends this pair's sync.
pub(super) fn same_pairing(read: &store::Pair, current: &store::Pair) -> bool {
    (&read.project_id, &read.owner, &read.repo, read.issue_number)
        == (
            &current.project_id,
            &current.owner,
            &current.repo,
            current.issue_number,
        )
}

/// The plan's local writes minus any field the board changed since the run
/// read the task: that newer edit stays, and since the baseline already holds
/// GitHub's value, the next run sends it. Labels merge per item, the run's
/// result against the board's change. A report row for a dropped write is
/// dropped with it, because nothing was overwritten.
fn writes_still_valid(
    plan: &Reconciliation,
    read: &Todo,
    current: &Todo,
) -> (LocalWrites, Vec<ReportRowDraft>) {
    let mut writes = plan.local_writes.clone();
    let mut dropped = Vec::new();
    if writes.title.is_some() && current.title != read.title {
        writes.title = None;
        dropped.push("title");
    }
    if writes.body.is_some() && current.body != read.body {
        writes.body = None;
        dropped.push("body");
    }
    if writes.status.is_some() && current.status != read.status {
        writes.status = None;
        dropped.push("state");
    }
    if writes.labels.is_some() {
        let (read_labels, board) = (
            syncable_labels(&read.labels),
            syncable_labels(&current.labels),
        );
        let merged = merge_label_sets(&read_labels, &board, &plan.next_baseline.labels);
        writes.labels = Some(keep_workflow_labels(&current.labels, &merged));
    }
    let rows = plan
        .report_rows
        .iter()
        .filter(|row| !(row.winner == "github" && dropped.contains(&row.field)));
    (writes, rows.cloned().collect())
}

/// The write half of a pair's sync, run after any outbound GitHub PATCH has
/// already succeeded: the local writes, the new baseline, and the pair's
/// resting state, in one transaction. The state reflects only the *last* run
/// (a clean run clears any earlier `errored`/`remotely-unlinked` mark).
/// Returns the report rows that still hold, or `None`, with nothing written,
/// when the task or its pairing is gone.
pub(super) async fn persist_pair(
    ctx: &PluginContext,
    pair: &store::Pair,
    read: &Todo,
    plan: &Reconciliation,
    now: &str,
) -> Result<Option<Vec<ReportRowDraft>>, PluginError> {
    let (pair, read, plan, now) = (pair.clone(), read.clone(), plan.clone(), now.to_string());
    ctx.db()?
        .call_mut(move |db| {
            let transaction = db.transaction()?;
            let current_pair: Option<store::Pair> = query_opt(
                &transaction,
                "SELECT * FROM github_pairs WHERE todo_id = ?",
                [&pair.todo_id],
            )?;
            let current = fetch_in(&transaction, &pair.todo_id)?;
            let (Some(current_pair), Some(current)) = (current_pair, current) else {
                return Ok(None);
            };
            if !same_pairing(&pair, &current_pair) {
                return Ok(None);
            }
            let (writes, rows) = writes_still_valid(&plan, &read, &current);
            let pair_state = if rows.is_empty() {
                PairState::Clean
            } else {
                PairState::Overwritten
            };
            apply_local_writes(&transaction, &pair.todo_id, &writes, &now)?;
            store::write_baseline_in(&transaction, &pair.todo_id, &plan.next_baseline, &now)?;
            store::set_pair_state_in(&transaction, &pair.todo_id, pair_state, None)?;
            transaction.commit()?;
            Ok(Some(rows))
        })
        .await
}
