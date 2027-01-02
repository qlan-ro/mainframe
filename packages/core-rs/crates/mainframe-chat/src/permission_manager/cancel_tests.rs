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

/// One message per call, as Claude writes them. The first call is `tu-restored`.
fn history(tools: &[&str], parent: Option<&str>) -> Vec<ChatMessage> {
    let ids = ["tu-restored", "tu-behind"];
    let calls = tools.iter().zip(ids).map(|(tool, id)| {
        let message = serde_json::json!({
            "id": id, "chatId": "chat-1", "type": "assistant", "timestamp": "",
            "content": [{"type": "tool_use", "id": id, "name": tool,
                "input": {}, "parentToolUseId": parent}]
        });
        serde_json::from_value(message).unwrap()
    });
    calls.collect()
}

#[test]
fn requests_restored_in_two_chats_have_their_own_ids_and_stay_answerable() {
    let mut manager = PermissionManager::new();
    let [first, second] = ["chat-1", "chat-2"].map(|chat| {
        manager.restore_pending_permission(chat, &history(&["ExitPlanMode"], None), &[]);
        manager.raised(chat)[0].request_id.clone()
    });
    assert!(!first.is_empty() && !second.is_empty());
    assert_ne!(first, second);

    assert_eq!(manager.end_session("chat-1"), std::slice::from_ref(&first));
    manager.restore_pending_permission("chat-1", &history(&["ExitPlanMode"], None), &[]);
    assert!(!manager.was_cancelled("chat-1", &first));
    assert!(manager.is_raised("chat-1", &first));
}

/// Codex writes its plan as plain text, so only what was asked tells it from an answer.
#[test]
fn a_finished_plan_is_restored_only_while_its_answer_was_owed() {
    let message = |id: &str, r#type: &str, text: &str| -> ChatMessage {
        serde_json::from_value(serde_json::json!({
            "id": id, "chatId": "chat-1", "type": r#type, "timestamp": "",
            "content": [{"type": "text", "text": text}]
        }))
        .unwrap()
    };
    let plan = message("plan-1", "assistant", "1. Fix it");
    let prompt = message("u2", "user", "Go on");
    for (case, history, asked, restored) in [
        ("owed", vec![plan.clone()], "plan-1", true),
        ("answered", vec![plan.clone()], "other", false),
        ("a later turn", vec![plan, prompt], "plan-1", false),
    ] {
        let mut manager = PermissionManager::new();
        manager.restore_pending_permission("chat-1", &history, &[asked.to_owned()]);
        let cards = manager.pending("chat-1");
        assert_eq!(cards.len(), usize::from(restored), "{case}");
        if let Some(card) = cards.first() {
            assert_eq!(card.tool_name, "ExitPlanMode");
            assert_eq!(card.input["plan"], "1. Fix it");
            assert!(
                is_finished_plan(&card.request_id) && manager.is_raised("chat-1", &card.request_id)
            );
        }
    }
}

#[test]
fn history_restores_only_what_was_asked_and_nobody_holds_live() {
    let restored = ControlRequest {
        request_id: "restored-chat-1-tu-restored".to_string(),
        ..request("restored")
    };
    let plan = ControlRequest {
        tool_name: "ExitPlanMode".to_owned(),
        ..restored.clone()
    };
    let asked: &[&str] = &["tu-restored"];
    for (case, tools, asked, parent, live, shown) in [
        (
            "an asked call",
            &["Bash"][..],
            asked,
            None,
            None,
            vec![restored.clone()],
        ),
        (
            "an asked call with another waiting behind it",
            &["Bash", "Write"],
            asked,
            None,
            None,
            vec![restored.clone()],
        ),
        (
            "a call cut off as it ran",
            &["Bash"][..],
            &["other"],
            None,
            None,
            vec![],
        ),
        ("a plan", &["ExitPlanMode"], &[], None, None, vec![plan]),
        (
            "a nested call",
            &["Bash"],
            asked,
            Some("agent"),
            None,
            vec![],
        ),
        (
            "a question",
            &["AskUserQuestion"],
            asked,
            None,
            None,
            vec![],
        ),
        (
            "a live request",
            &["Bash"][..],
            asked,
            None,
            Some(request("live")),
            vec![request("live")],
        ),
    ] {
        let asked: Vec<String> = asked.iter().map(|call| (*call).to_owned()).collect();
        let mut manager = PermissionManager::new();
        if let Some(live) = live {
            manager.enqueue("chat-1", live);
            manager.mark_raised("chat-1", "live");
        }

        manager.restore_pending_permission("chat-1", &history(tools, parent), &asked);

        assert_eq!(manager.pending("chat-1"), shown, "{case}");
        assert_eq!(manager.raised("chat-1"), shown, "{case}");
        assert_eq!(
            manager.cancel("chat-1", &restored.request_id),
            CancelOutcome::Unknown
        );
        assert_eq!(manager.raised("chat-1"), shown, "{case}");
    }
}
