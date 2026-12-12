//! CollabAgent sub-agent delegation: string→enum classifiers for the three
//! vocabularies the collab protocol uses. Pure, no I/O — shared by the live path
//! (`collab_card.rs`) and the reload path.

/// The `tool` field on a `collabAgentToolCall` item.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CollabTool {
    SpawnAgent,
    SendInput,
    ResumeAgent,
    Wait,
    CloseAgent,
    Unknown,
}

pub(crate) fn classify_collab_tool(tool: &str) -> CollabTool {
    match tool {
        "spawnAgent" => CollabTool::SpawnAgent,
        "sendInput" => CollabTool::SendInput,
        "resumeAgent" => CollabTool::ResumeAgent,
        "wait" => CollabTool::Wait,
        "closeAgent" => CollabTool::CloseAgent,
        _ => {
            tracing::debug!(tool, "unknown collab tool");
            CollabTool::Unknown
        }
    }
}

/// The `kind` field on a `subAgentActivity` item.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SubAgentKind {
    Started,
    Interacted,
    Interrupted,
    /// The child's turn ended: Codex reports it to the parent turn that spawned it.
    Completed,
    Unknown,
}

pub(crate) fn classify_sub_agent_kind(kind: &str) -> SubAgentKind {
    match kind {
        "started" => SubAgentKind::Started,
        "interacted" => SubAgentKind::Interacted,
        "interrupted" => SubAgentKind::Interrupted,
        "completed" => SubAgentKind::Completed,
        _ => {
            tracing::debug!(kind, "unknown subAgentActivity kind");
            SubAgentKind::Unknown
        }
    }
}

/// The `subagentFacts` a card carries once Codex reports its child completed:
/// the daemon stamps the end on the card (`TurnItemMeta::completes`), live and
/// from history.
pub(crate) fn completion_facts() -> serde_json::Value {
    serde_json::json!({"status": "completed", "completion": "completed"})
}

/// The `status` field on a `collabAgentToolCall` item. `"interrupted"` is
/// deliberately absent here — that terminal state arrives only via a
/// `subAgentActivity` ping's `kind`, never as a collab-call status.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CollabCallStatus {
    InProgress,
    Completed,
    Failed,
    Unknown,
}

pub(crate) fn classify_collab_status(status: &str) -> CollabCallStatus {
    match status {
        "inProgress" => CollabCallStatus::InProgress,
        "completed" => CollabCallStatus::Completed,
        "failed" => CollabCallStatus::Failed,
        _ => {
            tracing::debug!(status, "unknown collab call status");
            CollabCallStatus::Unknown
        }
    }
}
