use super::*;
use crate::test_support::FakeDeps;
use crate::test_support::test_chat;
use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent};
use mainframe_types::content::LeafContent;
use mainframe_types::time::now_iso8601;
use std::collections::HashMap;

#[derive(Default)]
struct FakeHost {
    events: Mutex<Vec<DaemonEvent>>,
}

impl PlanHost for FakeHost {
    fn emit_event(&self, event: DaemonEvent) {
        self.events.lock().unwrap().push(event);
    }
    fn clear_display_state(&self, _chat_id: &str) {}
    fn notify_surface(&self, _event: ChatSurfaceEvent) {}
    fn start_chat<'a>(&'a self, _chat_id: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async {})
    }
    fn send_message<'a>(
        &'a self,
        _chat_id: &'a str,
        _content: &'a str,
    ) -> BoxFuture<'a, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }
}

fn request(request_id: &str) -> ControlRequest {
    ControlRequest {
        request_id: request_id.to_string(),
        tool_name: "ExitPlanMode".to_string(),
        tool_use_id: "t1".to_string(),
        input: HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

fn text_message(text: &str) -> ChatMessage {
    ChatMessage {
        id: "m1".to_string(),
        chat_id: "c1".to_string(),
        r#type: ChatMessageType::Assistant,
        content: vec![MessageContent::Leaf(LeafContent::Text {
            text: text.to_string(),
            parent_tool_use_id: None,
        })],
        timestamp: now_iso8601(),
        metadata: None,
    }
}

#[tokio::test]
async fn approval_actions_touch_only_their_own_request_and_chat() {
    for (answered, clear_session, left, session, context) in [
        ("r2", false, "r1", Some("sess-1"), (90, Some(90), Some(100))),
        ("r1", true, "r2", None, (0, None, None)),
    ] {
        let mut chat = test_chat("c1");
        chat.vendor_session_id = Some("sess-1".to_string());
        chat.last_context_tokens_input = 90;
        chat.last_context_total_tokens = Some(90);
        chat.last_context_max_tokens = Some(100);
        let deps = FakeDeps::with_chats(vec![chat.clone()]);
        let shared = ChatShared::new(deps.clone());
        let active = Arc::new(Mutex::new(ActiveChat::new(chat, None)));
        shared.active_chats.insert("c1".into(), active.clone());
        let ctx = ChatPlanActionCtx {
            chat_id: "c1".to_string(),
            request_id: answered.to_string(),
            continues_turn: false,
            shared: shared.clone(),
            host: Arc::new(FakeHost::default()),
        };

        for id in ["r1", "r2"] {
            shared
                .permissions
                .lock()
                .unwrap()
                .enqueue("c1", request(id));
        }
        ctx.permissions_shift();
        let pending = shared.permissions.lock().unwrap().pending("c1");
        assert_eq!(pending, [request(left)]);

        let fork = mainframe_types::adapter::ForkSource {
            source_session_id: "parent".into(),
            resume_path: None,
            last_turn_id: None,
        };
        let fork = crate::fork::PendingForkState {
            fork_source: fork,
            snapshot_dir: "/nonexistent/fork".into(),
            provisional_title: String::new(),
        };
        deps.set_pending_fork("c1", fork);
        ctx.update_chat(PlanChatUpdate {
            plan_mode: Some(false),
            permission_mode: None,
            clear_vendor_session_id: clear_session,
        })
        .unwrap();
        let fork = crate::chat_manager::ChatStore::get_pending_fork(deps.as_ref(), "c1").unwrap();
        assert_eq!(
            fork.is_none(),
            clear_session,
            "nothing starts from the fork again"
        );
        let stored = deps.store.chats.lock().unwrap()["c1"].clone();
        assert_eq!(stored.vendor_session_id.as_deref(), session);
        let live = active.lock().unwrap().chat.clone();
        assert_eq!(live.vendor_session_id.as_deref(), session);
        let events = deps.events();
        let Some(DaemonEvent::ChatUpdated { chat: sent, .. }) = events.last() else {
            panic!("the change must be broadcast: {events:?}");
        };
        for chat in [&live, sent] {
            assert_eq!(
                (
                    chat.last_context_tokens_input,
                    chat.last_context_total_tokens,
                    chat.last_context_max_tokens,
                ),
                context
            );
        }

        assert_eq!(ctx.recover_latest_plan_file(), None);
        let plans = ["old", "new"]
            .map(|plan| text_message(&format!("Your plan has been saved to: /tmp/{plan}.md")));
        for chat_id in ["c1", "c2"] {
            shared.messages.lock().unwrap().set(chat_id, plans.to_vec());
        }
        let latest = ctx.recover_latest_plan_file();
        assert_eq!(latest.as_deref(), Some("/tmp/new.md"));
        ctx.clear_messages();
        let messages = shared.messages.lock().unwrap();
        assert_eq!(messages.get("c1"), Some(&Vec::new()));
        assert_eq!(messages.get("c2"), Some(&plans.to_vec()));
    }
}

#[test]
fn failed_no_process_plan_write_keeps_the_cached_mode_retryable() {
    let mut chat = test_chat("c1");
    chat.plan_mode = Some(true);
    chat.permission_mode = None;
    let deps = FakeDeps::with_chats(vec![chat.clone()]);
    let shared = ChatShared::new(deps.clone());
    let active = Arc::new(Mutex::new(ActiveChat::new(chat, None)));
    shared.active_chats.insert("c1".into(), active.clone());
    let handler = crate::plan_mode_handler::PlanModeHandler::new(ChatPlanModeCtx {
        shared,
        host: Arc::new(FakeHost::default()),
    });
    let response = serde_json::from_value(serde_json::json!({
        "requestId": "r1", "toolUseId": "t1", "behavior": "allow", "executionMode": "acceptEdits"
    }))
    .unwrap();
    *deps.store.write_failure.lock().unwrap() = Some("database unavailable".into());
    assert!(handler.handle_no_process(&active, &response).is_err());
    assert_eq!(active.lock().unwrap().chat.plan_mode, Some(true));
    assert_eq!(active.lock().unwrap().chat.permission_mode, None);
    assert!(
        matches!(deps.events().as_slice(), [DaemonEvent::Error { chat_id: Some(id), .. }] if id == "c1")
    );
    deps.clear_events();
    *deps.store.write_failure.lock().unwrap() = None;
    handler.handle_no_process(&active, &response).unwrap();
    assert_eq!(active.lock().unwrap().chat.plan_mode, Some(false));
    assert_eq!(
        active.lock().unwrap().chat.permission_mode,
        Some(ExecutionMode::AcceptEdits)
    );
    assert_eq!(deps.store.updates.lock().unwrap().len(), 1);
    assert!(matches!(
        deps.events().as_slice(),
        [DaemonEvent::ChatUpdated { .. }]
    ));
}
