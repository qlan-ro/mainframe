//! Mapping a `Chat` onto the orchestration tools' view of it.

use mainframe_orchestration::errors::cap_chars;
use mainframe_orchestration::ports::{ChatFolders, ChatView, PendingPermissionView};
use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::{Chat, ProcessState};
use mainframe_types::computer::input_for_others;
use mainframe_types::settings::ExecutionMode;

const PERMISSION_SUMMARY_CHARS: usize = 200;

pub(super) fn permission_view(request: &ControlRequest) -> PendingPermissionView {
    let input = input_for_others(&request.tool_name, &request.input);
    PendingPermissionView {
        tool_name: request.tool_name.clone(),
        summary: cap_chars(&input, PERMISSION_SUMMARY_CHARS),
    }
}

/// The adapter-neutral view. `working` covers a live turn and prompts the
/// CLI still holds in its own queue. Provenance comes off the `Chat` itself.
pub(super) fn chat_view(
    chat: Chat,
    pending: Option<PendingPermissionView>,
    queued: usize,
) -> ChatView {
    let turn_running = chat.process_state == Some(Some(ProcessState::Working));
    let delegated = chat.is_delegated();
    let parent_chat_id = chat.parent_chat_id.flatten();
    ChatView {
        id: chat.id,
        project_id: chat.project_id,
        title: chat.title,
        adapter_id: chat.adapter_id,
        model: chat.model,
        effort: None,
        permission_mode: chat.permission_mode.unwrap_or(ExecutionMode::Default),
        plan_mode: chat.plan_mode.unwrap_or(false),
        status: chat.status,
        working: turn_running || queued > 0,
        background_work: chat.background_activity.is_some(),
        queued_only: !turn_running && queued > 0,
        awaits_key: false,
        closing: false,
        cut_short: false,
        pending_permission: pending,
        temporary: chat.temporary,
        automation: chat.automation_run_id.is_some() && !delegated,
        in_automation_run: chat.automation_run_id.is_some(),
        parent_chat_id,
        created_by_chat_id: chat.orchestration.created_by_chat_id,
        task_id: chat.orchestration.delegation.map(|d| d.task_id),
        worktree_path: chat.worktree_path,
        branch_name: chat.branch_name,
        scratch_path: chat.scratch_path,
        folders: chat.bound_project_path.map(|primary| ChatFolders {
            primary,
            inputs: chat.input_folders.unwrap_or_default(),
        }),
        created_at: chat.created_at,
        updated_at: chat.updated_at,
    }
}
