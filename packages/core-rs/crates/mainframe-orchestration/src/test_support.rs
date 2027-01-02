//! Chats, services, and call contexts for the tool tests.

use std::sync::Arc;

use mainframe_types::adapter::{AdapterModel, EffortLevel};
use mainframe_types::chat::{Chat, ChatStatus};
use mainframe_types::events::DaemonEvent;
use mainframe_types::model_choice::unlisted_model;
use mainframe_types::settings::ExecutionMode;
use serde_json::json;

use crate::calls::CallCtx;
use crate::ports::ChatView;
use crate::service::OrchestrationService;
pub(crate) use crate::test_port::FakePort;
pub(crate) use crate::test_previews::{FakeDrafts, FakePreviews};
use crate::test_tasks::FakeTasks;

pub fn chat_view(id: &str) -> ChatView {
    ChatView {
        id: id.into(),
        project_id: "p".into(),
        title: Some(format!("Chat {id}")),
        adapter_id: "claude".into(),
        model: Some("default".into()),
        effort: None,
        permission_mode: ExecutionMode::Default,
        plan_mode: false,
        status: ChatStatus::Active,
        working: false,
        background_work: false,
        queued_only: false,
        awaits_key: false,
        closing: false,
        cut_short: false,
        pending_permission: None,
        temporary: false,
        automation: false,
        in_automation_run: false,
        parent_chat_id: None,
        created_by_chat_id: None,
        task_id: None,
        worktree_path: None,
        branch_name: None,
        folders: None,
        scratch_path: None,
        created_at: "2026-10-06T00:00:00.000Z".into(),
        updated_at: "2026-10-06T00:00:00.000Z".into(),
    }
}

pub fn model(id: &str, supported_efforts: &[EffortLevel]) -> AdapterModel {
    AdapterModel {
        supported_efforts: Some(supported_efforts.to_vec()),
        ..unlisted_model(id)
    }
}

/// A minimal wire `Chat` for `chat.updated` events in tests.
pub(crate) fn wire_chat(id: &str) -> Chat {
    let value = json!({
        "id": id, "adapterId": "claude", "projectId": "p", "status": "active",
        "createdAt": "", "updatedAt": "", "totalCost": 0.0,
        "totalTokensInput": 0, "totalTokensOutput": 0, "lastContextTokensInput": 0
    });
    serde_json::from_value(value).unwrap_or_else(|e| panic!("wire chat: {e}"))
}

/// A service over `port` and a live call context for `caller_chat_id`.
pub(crate) fn service_with(
    port: FakePort,
    caller_chat_id: &str,
) -> (Arc<OrchestrationService>, CallCtx) {
    service_with_tasks(port, FakeTasks::default(), caller_chat_id)
}

pub(crate) fn service_with_tasks(
    port: FakePort,
    tasks: FakeTasks,
    caller_chat_id: &str,
) -> (Arc<OrchestrationService>, CallCtx) {
    service_with_stores(port, tasks, FakePreviews::default(), caller_chat_id)
}

pub(crate) fn service_with_stores(
    port: FakePort,
    tasks: FakeTasks,
    previews: FakePreviews,
    caller_chat_id: &str,
) -> (Arc<OrchestrationService>, CallCtx) {
    service_with_all(port, tasks, previews, FakeDrafts::default(), caller_chat_id)
}

pub(crate) fn service_with_all(
    port: FakePort,
    tasks: FakeTasks,
    previews: FakePreviews,
    drafts: FakeDrafts,
    caller_chat_id: &str,
) -> (Arc<OrchestrationService>, CallCtx) {
    let svc = Arc::new(service_parts(port, tasks, previews, drafts));
    let ctx = call_ctx(&svc, caller_chat_id);
    (svc, ctx)
}

/// A service a test can still attach something to.
pub(crate) fn service_parts(
    port: FakePort,
    tasks: FakeTasks,
    previews: FakePreviews,
    drafts: FakeDrafts,
) -> OrchestrationService {
    port.lock().queued_tasks = Some(tasks.clone());
    let bots = Arc::new(port.clone());
    OrchestrationService::new(
        Arc::new(port),
        Arc::new(tasks),
        Arc::new(previews),
        Arc::new(drafts),
        "test",
        1,
    )
    .with_move_requests(bots.clone())
    .with_session_archive(bots)
}

/// A live call context for another chat on the same service.
pub(crate) fn call_ctx(svc: &OrchestrationService, chat_id: &str) -> CallCtx {
    let token = svc
        .credentials()
        .issue(chat_id, &format!("session-{chat_id}"));
    let caller = svc
        .credentials()
        .resolve(token.expose())
        .unwrap_or_else(|| panic!("caller"));
    CallCtx::begin(&caller, "n:1".into()).with_tool_call(Some(format!("toolu_{chat_id}")))
}

/// Delivers a plain `chat.updated` for `chat_id` to the service.
pub(crate) async fn announce(svc: &OrchestrationService, chat_id: &str) {
    svc.on_event(&DaemonEvent::ChatUpdated {
        chat: wire_chat(chat_id),
        reason: None,
    })
    .await;
}
