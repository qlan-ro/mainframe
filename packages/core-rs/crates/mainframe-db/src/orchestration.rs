//! Agent provenance on chats (migration 32): the stored `created_by_chat_id`
//! and the delegation state `CHAT_SELECT_FIELDS` derives from
//! `delegated_tasks` on every read.

use std::collections::HashSet;

use mainframe_types::orchestration::{ChatDelegation, ChatOrchestration, TaskRole, TaskStatus};

use rusqlite::Connection;

use crate::DbError;
use crate::chats::ChatsRepository;
use crate::project_handoffs::UNSTARTED;

impl ChatsRepository {
    /// Records which chat's agent created `chat_id` (and, for a delegated
    /// child, the parent it nests under).
    pub fn set_agent_lineage(
        &self,
        chat_id: &str,
        created_by_chat_id: &str,
        parent_chat_id: Option<&str>,
    ) -> Result<(), DbError> {
        self.db.execute(
            "UPDATE chats SET created_by_chat_id = ?, \
             parent_chat_id = COALESCE(?, parent_chat_id) WHERE id = ?",
            rusqlite::params![created_by_chat_id, parent_chat_id, chat_id],
        )?;
        Ok(())
    }
}

/// Chats with an open handoff proposal or a suggested move the user hasn't decided on.
pub fn chats_awaiting_decision(db: &Connection) -> Result<HashSet<String>, DbError> {
    let mut stmt = db.prepare_cached(&format!(
        "SELECT chat_id FROM session_move_requests r WHERE status = 'pending'
           AND NOT EXISTS (SELECT 1 FROM session_moves m WHERE m.chat_id = r.chat_id)
         UNION SELECT home_chat_id FROM project_handoff_proposals
         WHERE status = 'pending' OR ({UNSTARTED})
         UNION SELECT home_chat_id FROM remote_handoff_proposals
         WHERE status = 'pending' OR (status = 'approved' AND chat_id IS NULL)
         UNION SELECT chat_id FROM automation_proposals WHERE status = 'pending'"
    ))?;
    Ok(stmt
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?)
}

/// The orchestration fields a stored row holds. The chat manager fills in
/// `delegated_waiting`, `decision_waiting` and `agent_outbox`, which follow live state.
pub(crate) fn stored_orchestration(
    created_by_chat_id: Option<String>,
    asked_by_chat_id: Option<String>,
    delegation: Option<String>,
    active_child_ids: Option<String>,
    asked_child_ids: Option<String>,
    has_running_delegated_task: bool,
    owed_result: bool,
) -> ChatOrchestration {
    ChatOrchestration {
        created_by_chat_id,
        asked_by_chat_id,
        delegation: delegation.as_deref().and_then(parse_delegation),
        delegated_waiting: None,
        decision_waiting: None,
        agent_outbox: None,
        active_child_ids: split_ids(active_child_ids),
        asked_child_ids: split_ids(asked_child_ids),
        has_running_delegated_task,
        owed_result,
        awaits_report: false,
        owes_result: false,
    }
}

fn split_ids(packed: Option<String>) -> Vec<String> {
    packed
        .map(|ids| ids.split(' ').map(str::to_string).collect())
        .unwrap_or_default()
}

/// `"<task id> <role> <status>"` and when it ended, packed by one subquery. Every
/// part is an identifier, an enum word or an ISO time, so none holds a space.
fn parse_delegation(packed: &str) -> Option<ChatDelegation> {
    let mut parts = packed.split(' ');
    let task_id = parts.next()?.to_string();
    let role = TaskRole::parse(parts.next()?)?;
    let status = TaskStatus::parse(parts.next()?)?;
    Some(ChatDelegation {
        task_id,
        role,
        status,
        completed_at: parts.next().map(str::to_string),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_delegation_reads_the_packed_parts_and_rejects_garbage() {
        assert_eq!(
            parse_delegation("task_c1 review waiting"),
            Some(ChatDelegation {
                task_id: "task_c1".into(),
                role: TaskRole::Review,
                status: TaskStatus::Waiting,
                completed_at: None,
            })
        );
        let ended = parse_delegation("task_c1 review completed 2026-12-27T05:00:00.000Z").unwrap();
        assert_eq!(
            ended.completed_at.as_deref(),
            Some("2026-12-27T05:00:00.000Z")
        );
        assert_eq!(parse_delegation("task_c1 review"), None);
        assert_eq!(parse_delegation("task_c1 nope running"), None);
    }
}
