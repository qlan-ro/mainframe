//! Codex ends its turn with the plan, so the chat asks about it afterwards.

use super::*;
use mainframe_adapter_api::Adapter as _;
use mainframe_adapter_codex::CodexAdapter;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use serde_json::json;

#[tokio::test]
async fn approving_a_finished_codex_plan_leaves_plan_mode_and_starts_the_work() {
    let mut chat = test_chat("c1");
    chat.adapter_id = "codex".to_string();
    chat.plan_mode = Some(true);
    chat.process_state = Some(Some(ProcessState::Working));
    let deps = FakeDeps::with_chats(vec![chat.clone()]);
    deps.set_project_path("/tmp");
    *deps.adapters.plan_handler.lock().unwrap() =
        CodexAdapter::default().create_plan_mode_handler();
    let mgr = Arc::new(ChatManager::new(deps));
    mgr.attach_self();
    let session = RecSession::new("s1", false, true);
    seed_active(&mgr, "c1", chat, session.clone());
    let sink = mgr.event_handler.build_sink("c1", None);
    let mut state = CodexSessionState {
        thread_id: Some("t".to_string()),
        ..Default::default()
    };
    let plan = json!({"type": "plan", "id": "p", "text": "1. Fix it"});
    let ended = json!({"id": "turn", "status": "completed"});
    for (method, params) in [
        (
            "turn/started",
            json!({"threadId": "t", "turn": {"id": "turn"}}),
        ),
        (
            "item/completed",
            json!({"threadId": "t", "turnId": "turn", "item": plan}),
        ),
        ("turn/completed", json!({"threadId": "t", "turn": ended})),
    ] {
        handle_notification(method, &params, &sink, &mut state);
    }

    let card = mgr.get_pending_permission("c1").await.unwrap();
    assert_eq!(card.tool_name, "ExitPlanMode");
    let response = exit_plan_response(&card.request_id, Some(ExecutionMode::AcceptEdits), None);
    mgr.respond_to_permission("c1", response).await.unwrap();

    let sent = session.send_message_calls.lock().unwrap();
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0].0, "Implement the plan.");
    let chat = mgr.get_chat("c1").unwrap();
    assert_eq!(chat.plan_mode, Some(false));
    assert_eq!(chat.permission_mode, Some(ExecutionMode::AcceptEdits));
}
