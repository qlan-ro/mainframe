//! The tools. Each tool module owns its definition (what the model
//! sees), its input struct, and its handler.

use serde_json::{Value, json};

use crate::ports::ChatView;
use crate::state::ChatState;

mod artifact_create;
mod artifact_read;
mod artifact_update;
mod automation;
mod capabilities;
mod catalogue;
mod chat_archive;
mod chat_interrupt;
mod chat_launch;
mod chat_list;
mod chat_move_propose;
mod chat_read;
pub mod chat_read_items;
mod chat_send;
mod chat_wait;
mod computer;
mod computer_input;
mod computer_run;
mod computer_use;
mod computer_view;
mod credential_list;
mod credential_request;
mod delegate_task;
mod effort;
mod env_key_request;
mod handoff_propose;
mod html_render;
mod launch_common;
mod result_show;
mod task_status;

pub(crate) use catalogue::{Tool, list};

/// What `tools/list` says about one tool.
struct ToolDef {
    title: &'static str,
    description: &'static str,
    input_schema: Value,
    read_only: bool,
    destructive: bool,
    idempotent: bool,
}

impl ToolDef {
    fn to_json(&self, tool: Tool) -> Value {
        let mut listed = json!({
            "name": tool.name(),
            "title": self.title,
            "description": self.description,
            "inputSchema": self.input_schema,
            "annotations": {
                "title": self.title,
                "readOnlyHint": self.read_only,
                "destructiveHint": self.destructive,
                "idempotentHint": self.idempotent,
                "openWorldHint": tool == Tool::CredentialRequest,
            },
        });
        if tool.is_computer() {
            // Claude Code spends a turn on finding a tool that isn't loaded.
            listed["_meta"] = json!({ "anthropic/alwaysLoad": true });
        }
        listed
    }
}

/// One derivation for every reader: a task row makes a child `delegated`, a
/// temporary child is a side chat (never listed), any other child a `fork`.
fn lineage(chat: &ChatView) -> Value {
    match (&chat.task_id, &chat.parent_chat_id, chat.temporary) {
        (Some(_), _, _) => json!("delegated"),
        (None, Some(_), false) => json!("fork"),
        _ => Value::Null,
    }
}

/// The `ChatSummary` shape shared by `chat_list` and `chat_launch`.
pub(crate) fn chat_summary(chat: &ChatView, state: ChatState) -> Value {
    json!({
        "chatId": chat.id,
        "projectId": chat.project_id,
        "title": chat.title,
        "adapterId": chat.adapter_id,
        "model": chat.model,
        "permissionMode": chat.permission_mode,
        "planMode": chat.plan_mode,
        "state": state,
        "parentChatId": chat.parent_chat_id,
        "lineage": lineage(chat),
        "createdByChatId": chat.created_by_chat_id,
        "taskId": chat.task_id,
        "worktreePath": chat.worktree_path,
        "branchName": chat.branch_name,
        "createdAt": chat.created_at,
        "updatedAt": chat.updated_at,
    })
}
