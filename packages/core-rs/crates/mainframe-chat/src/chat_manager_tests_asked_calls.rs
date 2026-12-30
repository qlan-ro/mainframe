//! What a restart asks again: a transcript that ends in an open call does not
//! say whether the call waited for the person or was running.
use super::*;
use mainframe_adapter_api::test_support::FakeSession;
use mainframe_types::adapter::{ControlRequest, ControlResponse};
use serde_json::json;
use std::sync::atomic::Ordering;

fn deps_with_an_open_call() -> Arc<FakeDeps> {
    let mut chat = test_chat("c1");
    chat.vendor_session_id = Some("session".into());
    let deps = FakeDeps::with_chats(vec![chat]);
    let call = json!({"id": "m1", "chatId": "c1", "type": "assistant", "timestamp": "",
        "content": [{"type": "tool_use", "id": "call", "name": "Bash", "input": {}}]});
    *deps.adapters.history.lock().unwrap() = Some(vec![serde_json::from_value(call).unwrap()]);
    deps
}

fn request() -> ControlRequest {
    serde_json::from_value(json!({"requestId": "ask", "toolName": "Bash", "toolUseId": "call",
        "input": {}, "suggestions": []}))
    .unwrap()
}

fn allow() -> ControlResponse {
    serde_json::from_value(json!({"requestId": "ask", "toolUseId": "call", "toolName": "Bash",
        "behavior": "allow"}))
    .unwrap()
}

#[tokio::test]
async fn a_restart_asks_again_only_about_a_call_that_still_waited_for_the_person() {
    for (case, asked, end, shown) in [
        ("a command cut off as it ran", false, "", false),
        ("a request left open", true, "", true),
        ("a request the closing app withdrew", true, "closing", true),
        ("a request withdrawn before", true, "withdrawn", false),
        ("an allowed command cut off as it ran", true, "allowed", false),
    ] {
        let deps = deps_with_an_open_call();
        let before = ChatManager::new(deps.clone());
        let session = Arc::new(FakeSession {
            spawned: true,
            ..Default::default()
        });
        seed_active(&before, "c1", test_chat("c1"), session);
        let sink = before.event_handler.build_sink("c1", None);
        if asked {
            sink.on_permission(request());
        }
        let shared = &before.shared;
        shared.stopping.store(end == "closing", Ordering::SeqCst);
        match end {
            "allowed" => before.respond_to_permission("c1", allow()).await.unwrap(),
            "" => {}
            _ => sink.on_permission_cancelled("ask"),
        }

        let after = ChatManager::new(deps);
        after.load_chat("c1").await;

        assert_eq!(after.get_messages("c1").await.len(), 1, "{case}");
        let open = after.shared.permissions.lock().unwrap().raised("c1");
        let open: Vec<_> = open.iter().map(|r| r.tool_use_id.as_str()).collect();
        assert_eq!(open == ["call"], shown, "{case}");
    }
}
