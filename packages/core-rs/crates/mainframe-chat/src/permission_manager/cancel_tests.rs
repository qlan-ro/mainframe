//! What `cancel` leaves behind, and what a history restore may put in its way.

use super::*;

pub(super) fn request(request_id: &str) -> ControlRequest {
    ControlRequest {
        request_id: request_id.to_string(),
        tool_name: "Bash".to_string(),
        tool_use_id: format!("tu-{request_id}"),
        input: std::collections::HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

#[test]
fn a_cancelled_id_is_remembered_in_its_own_chat_until_the_chat_is_forgotten() {
    let mut manager = PermissionManager::new();
    for id in ["r1", "r2", "r3"] {
        manager.enqueue("chat-1", request(id));
    }
    manager.enqueue("chat-2", request("r2"));

    assert_eq!(manager.cancel("chat-1", "r2"), CancelOutcome::Waiting);
    assert_eq!(manager.cancel("chat-1", "r2"), CancelOutcome::Unknown);
    assert_eq!(manager.pending("chat-1"), [request("r1"), request("r3")]);
    assert_eq!(manager.pending("chat-2"), [request("r2")]);
    assert!(!manager.was_cancelled("chat-2", "r2"));

    manager.clear("chat-1");
    assert!(manager.was_cancelled("chat-1", "r2"));
    manager.forget("chat-1");
    assert!(!manager.was_cancelled("chat-1", "r2"));

    for i in 0..=CANCELLED_MEMORY {
        let id = format!("id-{i}");
        manager.enqueue("chat-1", request(&id));
        manager.cancel("chat-1", &id);
    }
    assert!(!manager.was_cancelled("chat-1", "id-0"), "the oldest goes");
    assert!(manager.was_cancelled("chat-1", "id-1"));
}

#[test]
fn history_restores_only_a_top_level_tool_nobody_holds_live() {
    let placeholder = ControlRequest {
        request_id: String::new(),
        ..request("restored")
    };
    for (case, tool, parent, live, shown) in [
        ("a tool call", "Bash", None, None, vec![placeholder.clone()]),
        ("a nested call", "Bash", Some("agent"), None, vec![]),
        ("a question", "AskUserQuestion", None, None, vec![]),
        (
            "a live request",
            "Bash",
            None,
            Some(request("live")),
            vec![request("live")],
        ),
    ] {
        let message = serde_json::from_value(serde_json::json!({
            "id": "m1", "chatId": "chat-1", "type": "assistant", "timestamp": "",
            "content": [{"type": "tool_use", "id": "tu-restored", "name": tool,
                "input": {}, "parentToolUseId": parent}]
        }))
        .unwrap();
        let mut manager = PermissionManager::new();
        if let Some(live) = live {
            manager.enqueue("chat-1", live);
            manager.mark_raised("chat-1", "live");
        }

        manager.restore_pending_permission("chat-1", &[message]);

        assert_eq!(manager.pending("chat-1"), shown, "{case}");
        assert_eq!(manager.raised("chat-1"), shown, "{case}");
        assert_eq!(manager.cancel("chat-1", ""), CancelOutcome::Unknown);
        assert_eq!(manager.raised("chat-1"), shown, "{case}");
    }
}
