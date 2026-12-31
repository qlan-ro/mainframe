use crate::DbError;
use crate::delegated_tasks::{is_task, open_task_statuses};
use crate::orchestration::stored_orchestration;
use crate::sql_types::{FromRow, JsonCol, SqlEnum};
use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::{Chat, ChatStatus, NO_PROJECT_ID, ProcessState, SessionTuning};
use mainframe_types::orchestration::ChatOrchestration;
use mainframe_types::session_move::MovedTo;
use mainframe_types::settings::ExecutionMode;
use serde::de::DeserializeOwned;

/// Declares [`ChatRow`] with the SQL each field is read from. The projection
/// and the reads by position come from this one list, so they cannot disagree.
macro_rules! chat_row {
    ($first:ident: $first_ty:ty = $first_sql:expr, $($field:ident: $ty:ty = $sql:expr,)+) => {
        pub(crate) struct ChatRow {
            $first: $first_ty,
            $($field: $ty,)+
        }

        impl ChatRow {
            pub(super) const PROJECTION: &str = concat!($first_sql, $(", ", $sql,)+);
        }

        impl FromRow for ChatRow {
            type Error = DbError;
            fn from_row(row: &rusqlite::Row<'_>) -> Result<Self, DbError> {
                let mut index = 0;
                Ok(Self {
                    $first: row.get(index)?,
                    $($field: {
                        index += 1;
                        row.get(index)?
                    },)+
                })
            }
        }
    };
}

// Stored as snake_case columns, integers for booleans and JSON text for arrays;
// `into_chat` is the one mapping onto the wire `Chat`.
chat_row! {
    id: String = "id",
    adapter_id: String = "adapter_id",
    project_id: String = "project_id",
    title: Option<String> = "title",
    vendor_session_id: Option<String> = "claude_session_id",
    session_file_path: Option<String> = "session_file_path",
    model: Option<String> = "model",
    permission_mode: Option<String> = "permission_mode",
    plan_mode: i64 = "plan_mode",
    status: String = "status",
    created_at: String = "created_at",
    updated_at: String = "updated_at",
    total_cost: f64 = "total_cost",
    total_tokens_input: i64 = "total_tokens_input",
    total_tokens_output: i64 = "total_tokens_output",
    last_context_tokens_input: i64 = "last_context_tokens_input",
    last_context_total_tokens: Option<i64> = "last_context_total_tokens",
    last_context_max_tokens: Option<i64> = "last_context_max_tokens",
    mentions: Option<String> = "mentions",
    modified_files: Option<String> = "modified_files",
    bound_project_path: Option<String> = "bound_project_path",
    input_folders: Option<String> = "input_folders",
    worktree_path: Option<String> = "worktree_path",
    branch_name: Option<String> = "branch_name",
    base_branch: Option<String> = "base_branch",
    failed_at: Option<String> = "failed_at",
    failure_reason: Option<String> = "failure_reason",
    stopped_by: Option<String> = "stopped_by",
    decided_alone: Option<String> = "decided_alone",
    last_answer: Option<String> = "last_answer",
    outcome: Option<String> = "outcome",
    process_state: Option<String> = "process_state",
    transcript_missing: Option<i64> = "transcript_missing",
    todos: Option<String> = "todos",
    pinned: Option<i64> = "pinned",
    effort: Option<String> = "effort",
    fast: Option<i64> = "fast",
    ultracode: Option<i64> = "ultracode",
    adaptive_thinking: Option<i64> = "adaptive_thinking",
    detected_prs: Option<String> = "detected_prs",
    automation_run_id: Option<String> = "automation_run_id",
    temporary: i64 = "temporary",
    context_lost_at: Option<String> = "context_lost_at",
    vendor_session_ephemeral: Option<i64> = "vendor_session_ephemeral",
    scratch_path: Option<String> = "scratch_path",
    parent_chat_id: Option<String> = "parent_chat_id",
    imported_at: Option<String> = "imported_at",
    last_written_at: Option<String> = "last_written_at",
    unread_at: Option<String> = "unread_at",
    task_key: Option<String> = "task_key",
    task_started_at: Option<String> = "task_started_at",
    side_chat_id: Option<String> = "(SELECT s.id FROM chats s \
        WHERE s.parent_chat_id = chats.id AND s.temporary = 1 AND s.deleted_at IS NULL)",
    created_by_chat_id: Option<String> = "created_by_chat_id",
    asked_by_chat_id: Option<String> = "(SELECT a.id FROM project_bot_consults r \
        JOIN chats a ON a.id = r.home_chat_id WHERE r.chat_id = chats.id \
        AND (a.project_id = chats.project_id OR chats.project_id = 'mainframe-no-project') \
        AND a.deleted_at IS NULL)",
    delegation: Option<String> = concat!(
        "(SELECT t.id || ' ' || t.role || ' ' || t.status \
        || COALESCE(' ' || t.completed_at, '') \
        FROM delegated_tasks t WHERE t.child_chat_id = chats.id AND t.",
        is_task!(),
        ")"
    ),
    active_child_ids: Option<String> = concat!(
        "(WITH RECURSIVE open_tasks(child) AS ( \
            SELECT t.child_chat_id FROM delegated_tasks t \
              WHERE t.parent_chat_id = chats.id AND t.",
        is_task!(),
        " AND t.status IN ",
        open_task_statuses!(),
        " UNION SELECT t.child_chat_id FROM delegated_tasks t JOIN open_tasks o \
            ON t.parent_chat_id = o.child WHERE t.",
        is_task!(),
        " AND t.status IN ",
        open_task_statuses!(),
        ") SELECT group_concat(child, ' ') FROM open_tasks)"
    ),
    asked_child_ids: Option<String> = concat!(
        "(WITH RECURSIVE asked(child) AS ( \
            SELECT r.chat_id FROM project_bot_consults r JOIN chats a ON a.id = r.chat_id \
              WHERE r.home_chat_id = chats.id AND a.deleted_at IS NULL AND a.status <> 'archived' \
            UNION SELECT t.child_chat_id FROM delegated_tasks t JOIN asked ON t.parent_chat_id = asked.child \
              WHERE t.",
        is_task!(),
        " AND t.status IN ",
        open_task_statuses!(),
        ") SELECT group_concat(child, ' ') FROM asked)"
    ),
    has_running_delegated_task: bool = concat!(
        "EXISTS(SELECT 1 FROM delegated_tasks t \
        WHERE t.parent_chat_id = chats.id AND t.status = 'running' AND t.",
        is_task!(),
        ")"
    ),
    owed_result: bool = "EXISTS(SELECT 1 FROM delegated_tasks t \
        WHERE t.parent_chat_id = chats.id AND t.delivery = 'owed')",
    awaits_report: bool = concat!(
        "EXISTS(SELECT 1 FROM delegated_tasks t \
        WHERE t.parent_chat_id = chats.id AND t.role = 'session' AND t.status IN ",
        open_task_statuses!(),
        ")"
    ),
    owes_result: bool = "EXISTS(SELECT 1 FROM delegated_tasks t \
        WHERE t.child_chat_id = chats.id AND t.delivery IN ('pending', 'owed', 'queued'))",
    moved_to: Option<String> = "(SELECT m.worker_id FROM session_moves m WHERE m.chat_id = chats.id)",
    arrived_chat_id: Option<String> = "(SELECT m.arrived_chat_id FROM session_moves m \
        WHERE m.chat_id = chats.id)",
}

impl ChatRow {
    fn take_orchestration(&mut self) -> ChatOrchestration {
        let stored = stored_orchestration(
            self.created_by_chat_id.take(),
            self.asked_by_chat_id.take(),
            self.delegation.take(),
            self.active_child_ids.take(),
            self.asked_child_ids.take(),
            self.has_running_delegated_task,
            self.owed_result,
        );
        ChatOrchestration {
            awaits_report: self.awaits_report,
            owes_result: self.owes_result,
            ..stored
        }
    }

    fn take_tuning(&mut self) -> SessionTuning {
        SessionTuning {
            effort: parse_effort(self.effort.take()).map(Some),
            fast: parse_nullable_bool(self.fast),
            ultracode: parse_nullable_bool(self.ultracode),
            adaptive_thinking: parse_nullable_bool(self.adaptive_thinking),
        }
    }

    fn take_moved(&mut self) -> Option<MovedTo> {
        let to = self.moved_to.take()?;
        let chat_id = self.arrived_chat_id.take();
        Some(MovedTo { to, chat_id })
    }

    fn take_last_turn(&mut self) -> Chat {
        Chat {
            failed_at: self.failed_at.take(),
            failure_reason: self.failure_reason.take(),
            stopped_by: JsonCol::or_default("stopped_by", self.stopped_by.take(), None),
            decided_alone: JsonCol::or_default("decided_alone", self.decided_alone.take(), vec![]),
            last_answer: self.last_answer.take(),
            outcome: self.outcome.take(),
            last_written_at: self.last_written_at.take(),
            unread_at: self.unread_at.take(),
            process_state: Some(parse_process_state(self.process_state.take())),
            ..Chat::default()
        }
    }

    pub(super) fn into_chat(mut self) -> Chat {
        let moved = self.take_moved();
        let orchestration = self.take_orchestration();
        let tuning = self.take_tuning();
        let last_turn = self.take_last_turn();
        Chat {
            id: self.id,
            adapter_id: self.adapter_id,
            no_project: self.project_id == NO_PROJECT_ID,
            project_id: self.project_id,
            title: self.title,
            vendor_session_id: self.vendor_session_id,
            session_file_path: self.session_file_path,
            model: self.model,
            permission_mode: parse_execution_mode(self.permission_mode),
            plan_mode: Some(self.plan_mode != 0),
            status: parse_chat_status(self.status),
            created_at: self.created_at,
            updated_at: self.updated_at,
            total_cost: self.total_cost,
            total_tokens_input: self.total_tokens_input,
            total_tokens_output: self.total_tokens_output,
            last_context_tokens_input: self.last_context_tokens_input,
            last_context_total_tokens: self.last_context_total_tokens.map(|n| n as u64),
            last_context_max_tokens: self.last_context_max_tokens.map(|n| n as u64),
            mentions: Some(parse_json_array("mentions", self.mentions)),
            modified_files: Some(parse_json_array("modified_files", self.modified_files)),
            bound_project_path: self.bound_project_path,
            input_folders: non_empty(parse_json_array("input_folders", self.input_folders)),
            worktree_path: self.worktree_path.filter(|s| !s.is_empty()),
            branch_name: self.branch_name.filter(|s| !s.is_empty()),
            base_branch: self.base_branch,
            transcript_missing: Some(self.transcript_missing.is_some_and(|n| n != 0)),
            todos: JsonCol::or_default("todos", self.todos, None),
            pinned: Some(self.pinned.is_some_and(|n| n != 0)),
            tuning,
            detected_prs: Some(parse_json_array("detected_prs", self.detected_prs)),
            automation_run_id: self.automation_run_id,
            temporary: self.temporary != 0,
            context_lost_at: self.context_lost_at,
            vendor_session_ephemeral: self.vendor_session_ephemeral.is_some_and(|n| n != 0),
            scratch_path: self.scratch_path,
            parent_chat_id: Some(self.parent_chat_id),
            imported_at: self.imported_at,
            task_key: self.task_key,
            task_started_at: self.task_started_at,
            side_chat_id: self.side_chat_id,
            moved,
            orchestration,
            ..last_turn
        }
    }
}

pub(crate) fn parse_effort(value: Option<String>) -> Option<EffortLevel> {
    SqlEnum::or_default(value, None)
}

fn parse_nullable_bool(value: Option<i64>) -> Option<Option<bool>> {
    Some(value.map(|value| value != 0))
}

fn parse_execution_mode(value: Option<String>) -> Option<ExecutionMode> {
    SqlEnum::or_default(value, None)
}

fn parse_process_state(value: Option<String>) -> Option<ProcessState> {
    SqlEnum::or_default(value, None)
}

fn parse_chat_status(value: String) -> ChatStatus {
    SqlEnum::or_default(Some(value), ChatStatus::Active)
}

fn non_empty(list: Vec<String>) -> Option<Vec<String>> {
    (!list.is_empty()).then_some(list)
}

pub(super) fn parse_json_array<T: DeserializeOwned>(
    column: &'static str,
    value: Option<String>,
) -> Vec<T> {
    JsonCol::or_default(column, value, Vec::new())
}
