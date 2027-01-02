//! Writes a reconciliation's two output halves: the local side goes straight
//! to the `todos` table (never through the touch map, so an inbound sync
//! write never reads as a fresh local edit — D3/AC15) and the remote side
//! becomes a single `IssuePatch`.

use mainframe_types::time::now_iso8601;
use rusqlite::Connection;
use rusqlite::types::Value as SqlValue;

use crate::PluginError;
use crate::github_port::{IssuePatch, IssueState};
use crate::todos::repo;
use crate::todos::types::{DROP_OLD_REASON, Todo};
use crate::todos_github::reconcile::{
    Baseline, LocalWrites, Reconciliation, RemoteWrites, ReportRowDraft, close_reason,
    project_status,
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

pub(super) struct PairProgress {
    pub baseline: Baseline,
    pub overwritten: bool,
}

impl PairProgress {
    fn state(&self) -> PairState {
        if self.overwritten {
            PairState::Overwritten
        } else {
            PairState::Clean
        }
    }

    fn record_update(&mut self, local: &Todo, current: &Todo, plan: &Reconciliation) {
        let writes = &plan.remote_writes;
        let next = &plan.next_baseline;
        // Our PATCH bumps the issue timestamp even for fields we only read.
        if writes.title.is_some() || current.title != local.title {
            self.baseline.title.clone_from(&next.title);
            self.baseline.superseded.title = plan.local_writes.title.is_some();
        }
        if writes.body.is_some() || current.body != local.body {
            self.baseline.body.clone_from(&next.body);
            self.baseline.superseded.body = plan.local_writes.body.is_some();
        }
        let state = |todo: &Todo| {
            let status = project_status(todo.status.as_str());
            (
                status,
                (status == "closed").then(|| close_reason(todo.resolution.as_ref())),
            )
        };
        if writes.state.is_some() || state(current) != state(local) {
            self.baseline.state.clone_from(&next.state);
            self.baseline.reason = next.reason;
            self.baseline.superseded.state = plan.local_writes.status.is_some();
        }
        if writes.labels.is_some() {
            // Remote additions and removals still need to reach the task on retry.
            self.baseline.labels = local
                .labels
                .iter()
                .filter(|l| self.baseline.labels.contains(l) || next.labels.contains(l))
                .cloned()
                .collect();
        }
    }
}

pub(super) enum Outcome {
    Saved,
    Changed(PairProgress),
    Unlinked,
}

pub(super) async fn persist_pair(
    scope: &super::RunScope<'_>,
    run: &store::Run,
    pair: &store::Pair,
    local: Todo,
    mut plan: Reconciliation,
    mut progress: PairProgress,
) -> Result<Outcome, PluginError> {
    let mut run = run.clone();
    run.finished_at = now_iso8601();
    let mut rows = report_rows(&run.id, pair, &local, std::mem::take(&mut plan.report_rows));
    let (instance_id, todo_id) = (scope.instance_id.clone(), pair.todo_id.clone());
    scope
        .ctx
        .db()?
        .call_mut(move |db| {
            let tx = db.transaction()?;
            if !store::is_linked_in(&tx, &run.project_id, &instance_id)? {
                return Ok(Outcome::Unlinked);
            }
            let current = repo::fetch_in(&tx, &todo_id)?;
            let at = &run.finished_at;
            let previous = progress.baseline.superseded.clone();
            let changed = current.as_ref() != Some(&local);
            if changed {
                if plan.remote_writes == RemoteWrites::default() {
                    return Ok(Outcome::Changed(progress));
                }
                progress.record_update(&local, current.as_ref().unwrap_or(&local), &plan);
                rows.retain(|row| row.winner == "local");
            } else {
                run.pairs_reconciled += 1;
                apply_local_writes(&tx, &todo_id, &plan.local_writes, at)?;
                progress.baseline = plan.next_baseline;
            }
            progress.overwritten |= !rows.is_empty();
            store::write_baseline_in(&tx, &todo_id, &progress.baseline, &previous, at)?;
            store::set_pair_state_in(&tx, &todo_id, progress.state(), None)?;
            store::save_report_rows_in(&tx, &run, &rows)?;
            tx.commit()?;
            Ok(if changed {
                Outcome::Changed(progress)
            } else {
                Outcome::Saved
            })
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
