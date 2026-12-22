//! What a task the CLI starts is, and whether the call that launched it
//! waits on it.

use mainframe_types::background_task::BackgroundWorkKind;

/// CLI `task_type` → client-facing kind. Prefix-tolerant (`local_agent`,
/// `remote_agent`, teammates → agent) so new CLI variants degrade gracefully;
/// genuinely unknown types land in `Other`, never dropped.
pub fn map_task_kind(task_type: Option<&str>, has_bash_metadata: bool) -> BackgroundWorkKind {
    let Some(task_type) = task_type else {
        return if has_bash_metadata {
            BackgroundWorkKind::Bash
        } else {
            BackgroundWorkKind::Other
        };
    };
    if task_type.contains("bash") {
        BackgroundWorkKind::Bash
    } else if task_type.contains("agent") || task_type.contains("teammate") {
        BackgroundWorkKind::Agent
    } else if task_type.contains("workflow") {
        BackgroundWorkKind::Workflow
    } else {
        BackgroundWorkKind::Other
    }
}

/// Whether the call that launched a task waits on it. The CLI says so for
/// shells and local agents; without that, the launch's own
/// `run_in_background` decides. Every other kind runs apart from the turn.
pub(crate) fn is_foreground(
    task_type: Option<&str>,
    is_backgrounded: Option<bool>,
    launched_in_background: bool,
) -> bool {
    matches!(task_type, Some("local_bash" | "local_agent"))
        && !is_backgrounded.unwrap_or(launched_in_background)
}
