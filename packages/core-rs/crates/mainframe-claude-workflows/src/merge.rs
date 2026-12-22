//! Precedence between two views of the same workflow run.
//!
//! [`resolve_record`] applies a disk record to the run the store retained.
//! Terminal reconciliation uses it live, and [`merge_runs`] uses it for the
//! REST history, so both views settle a run the same way. Two runs are the
//! same run when their `run_id`s match, or, when either side lacks one, their
//! `task_id`s match.
//!
//! Merge rules (`tests/merge_precedence.rs` covers each):
//!
//! 1. A record settles the retained run through [`resolve_record`].
//! 2. A record with no phases or agents never displaces a run that has them.
//! 3. A run present on one side only passes through unchanged.
//! 4. Output is ordered by `structure_revision`, else `terminal_at`, else 0,
//!    then by `task_id`.

use mainframe_types::claude_workflow::{ClaudeWorkflowRun, ClaudeWorkflowRunStatus};

/// Folds disk `records` into the store's `memory` runs under the rules above.
pub fn merge_runs(
    mut memory: Vec<ClaudeWorkflowRun>,
    records: Vec<ClaudeWorkflowRun>,
) -> Vec<ClaudeWorkflowRun> {
    let retained = memory.len();
    for record in records {
        match memory[..retained]
            .iter_mut()
            .find(|run| same_run(&record, run))
        {
            Some(run) => *run = resolve_record(run, &record),
            None => memory.push(record),
        }
    }
    sort_runs(&mut memory);
    memory
}

/// Applies a record to the run the store retained for the same task. A record
/// is final, so it replaces `status`, `structure_revision`, `phases` and
/// `agents` whatever the revisions say. Cumulative totals keep the larger
/// value so observed numbers never regress.
///
/// Two carve-outs: an empty record keeps the retained structure (rule 2), and
/// an `Unavailable` status, the record path's stand-in for a status it could
/// not classify, does not overwrite a known one.
pub(crate) fn resolve_record(
    retained: &ClaudeWorkflowRun,
    incoming: &ClaudeWorkflowRun,
) -> ClaudeWorkflowRun {
    let mut resolved = retained.clone();
    fill_missing_identity(&mut resolved, incoming);
    if incoming.status != ClaudeWorkflowRunStatus::Unavailable {
        resolved.status = incoming.status;
    }
    resolved.terminal_at = incoming.terminal_at.or(retained.terminal_at);
    resolved.total_tokens = retained.total_tokens.max(incoming.total_tokens);
    resolved.duration_ms = retained.duration_ms.max(incoming.duration_ms);

    if has_structure(incoming) || !has_structure(retained) {
        resolved.source = incoming.source;
        resolved.structure_revision = incoming.structure_revision;
        resolved.phases.clone_from(&incoming.phases);
        resolved.agents.clone_from(&incoming.agents);
    }

    resolved
}

/// Rule 4's order, shared with `ClaudeWorkflowStore::runs_for_chat`.
pub(crate) fn sort_runs(runs: &mut [ClaudeWorkflowRun]) {
    runs.sort_by(|a, b| sort_key(a).cmp(&sort_key(b)));
}

fn sort_key(run: &ClaudeWorkflowRun) -> (i64, &str) {
    (
        run.structure_revision.or(run.terminal_at).unwrap_or(0),
        &run.task_id,
    )
}

fn same_run(a: &ClaudeWorkflowRun, b: &ClaudeWorkflowRun) -> bool {
    match (&a.run_id, &b.run_id) {
        (Some(a_id), Some(b_id)) => a_id == b_id,
        _ => a.task_id == b.task_id,
    }
}

fn has_structure(run: &ClaudeWorkflowRun) -> bool {
    !run.phases.is_empty() || !run.agents.is_empty()
}

fn fill_missing_identity(run: &mut ClaudeWorkflowRun, other: &ClaudeWorkflowRun) {
    if run.run_id.is_none() {
        run.run_id.clone_from(&other.run_id);
    }
    if run.workflow_name.is_none() {
        run.workflow_name.clone_from(&other.workflow_name);
    }
}
