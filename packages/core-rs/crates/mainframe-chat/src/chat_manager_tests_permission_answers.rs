//! What a permission answer may save is decided in the chat layer, for every
//! client. A child module of `tests`, so it sees its fakes.

use super::*;
use mainframe_types::adapter::{ControlBehavior, ControlUpdate};
use serde_json::json;

fn update(value: serde_json::Value) -> ControlUpdate {
    serde_json::from_value(value).unwrap()
}

fn rule() -> ControlUpdate {
    update(json!({
        "type": "addRules",
        "rules": [{ "toolName": "Bash", "ruleContent": "cargo test *" }],
        "behavior": "allow",
        "destination": "localSettings"
    }))
}

fn mode(name: &str) -> ControlUpdate {
    update(json!({ "type": "setMode", "mode": name, "destination": "session" }))
}

async fn answer(updates: Vec<ControlUpdate>) -> (Vec<ControlUpdate>, Vec<String>) {
    let mgr = ChatManager::new(FakeDeps::arc());
    let session = RecSession::new("c1", true, true);
    seed_active(
        &mgr,
        "c1",
        working_chat("c1", Some("t"), true),
        session.clone(),
    );
    mgr.respond_to_permission(
        "c1",
        ControlResponse {
            request_id: "r1".into(),
            tool_use_id: "t1".into(),
            tool_name: Some("Bash".into()),
            behavior: ControlBehavior::Allow,
            updated_input: None,
            question_answers: None,
            updated_permissions: Some(updates),
            message: None,
            execution_mode: None,
            clear_context: None,
            scope: None,
        },
    )
    .await
    .unwrap();
    let sent = session.responded_calls.lock().unwrap()[0]
        .updated_permissions
        .clone()
        .unwrap();
    let lines = mgr
        .shared
        .messages
        .lock()
        .unwrap()
        .get("c1")
        .into_iter()
        .flatten()
        .filter(|message| message.r#type == ChatMessageType::System)
        .flat_map(|message| message.content.clone())
        .filter_map(|content| match content {
            MessageContent::Leaf(LeafContent::Text { text, .. }) => Some(text),
            _ => None,
        })
        .collect();
    (sent, lines)
}

#[tokio::test]
async fn a_mode_wider_than_auto_edits_is_taken_out_and_the_session_says_so() {
    for (name, label) in [
        ("yolo", "Unattended"),
        ("auto", "Auto"),
        ("bypassPermissions", "Unattended"),
    ] {
        let (sent, lines) = answer(vec![rule(), mode(name)]).await;

        assert_eq!(sent, vec![rule()]);
        assert_eq!(
            lines,
            vec![format!(
                "Not saved with the permission answer: switching permissions to {label}."
            )]
        );
    }
}

#[tokio::test]
async fn an_update_it_cannot_read_is_taken_out_and_the_session_says_so() {
    let (sent, lines) = answer(vec![
        update(json!({ "type": "someday", "everything": true })),
        rule(),
    ])
    .await;

    assert_eq!(sent, vec![rule()]);
    assert_eq!(
        lines,
        vec!["Not saved with the permission answer: a change that could not be read (someday)."]
    );
}

#[tokio::test]
async fn an_answer_it_may_save_in_full_is_forwarded_with_nothing_said() {
    let updates = vec![rule(), mode("acceptEdits"), mode("plan")];
    let (sent, lines) = answer(updates.clone()).await;

    assert_eq!(sent, updates);
    assert!(lines.is_empty());
}

fn raise(
    mgr: &ChatManager,
    tool: &str,
    input: std::collections::HashMap<String, serde_json::Value>,
) {
    let request = mainframe_types::adapter::ControlRequest {
        request_id: "provider-id".into(),
        tool_name: tool.into(),
        tool_use_id: "call".into(),
        input,
        suggestions: vec![],
        decision_reason: None,
        options: None,
    };
    mgr.event_handler
        .build_sink("c1", None)
        .on_permission(request);
}

fn raise_notice(mgr: &ChatManager, tool: &str, command: &str) -> String {
    raise(mgr, tool, [("command".into(), json!(command))].into());
    mgr.shared
        .permissions
        .lock()
        .unwrap()
        .notice_id("c1", "provider-id")
        .unwrap()
        .into()
}

#[tokio::test]
async fn only_the_shown_command_can_be_approved_once_even_if_provider_ids_repeat() {
    let mgr = ChatManager::new(FakeDeps::arc());
    let session = RecSession::new("c1", true, true);
    seed_active(
        &mgr,
        "c1",
        working_chat("c1", Some("t"), true),
        session.clone(),
    );
    let id = raise_notice(&mgr, "Bash", "pwd");
    let allow = ControlBehavior::Allow;
    assert!(!mgr.answer_notice("other", &id, allow, Some("pwd")).await);
    assert!(!mgr.answer_notice("c1", &id, allow, Some("ls")).await);
    let (a, b) = tokio::join!(
        mgr.answer_notice("c1", &id, allow, Some("pwd")),
        mgr.answer_notice("c1", &id, allow, Some("pwd"))
    );
    assert_ne!(a, b);
    let new_id = raise_notice(&mgr, "Bash", "pwd");
    assert_ne!(id, new_id);
    assert!(!mgr.answer_notice("c1", &id, allow, Some("pwd")).await);
    assert!(
        mgr.answer_notice("c1", &new_id, ControlBehavior::Deny, None)
            .await
    );
    let calls = session.responded_calls.lock().unwrap();
    assert_eq!(calls.len(), 2);
    assert_eq!(calls[0].behavior, allow);
    assert!(calls[0].updated_permissions.is_none());
    assert_eq!(calls[1].behavior, ControlBehavior::Deny);
}

#[tokio::test]
async fn a_waiting_session_says_all_of_what_it_asks_until_it_is_answered() {
    let long = "a".repeat(300);
    let cut = format!("{}…", "a".repeat(3999));
    for (tool, input, text) in [
        (
            "Bash",
            json!({ "command": "git  push\n--force" }),
            Some("git  push\n--force"),
        ),
        ("Bash", json!({ "command": long }), Some(long.as_str())),
        (
            "Bash",
            json!({ "command": "a".repeat(5000) }),
            Some(cut.as_str()),
        ),
        (
            "command_execution",
            json!({ "command": "npm install", "environmentId": "local" }),
            Some("npm install"),
        ),
        (
            "Edit",
            json!({ "file_path": "src/a.rs", "new_string": "secret" }),
            Some("Edit src/a.rs"),
        ),
        (
            "AskUserQuestion",
            json!({ "questions": [{ "question": "Which?" }] }),
            Some("Which?"),
        ),
        ("ExitPlanMode", json!({ "plan": "All of it" }), None),
        ("mcp__mail__send", json!({ "body": "private" }), None),
    ] {
        let mgr = ChatManager::new(FakeDeps::arc());
        let chat = working_chat("c1", Some("t"), true);
        seed_active(&mgr, "c1", chat.clone(), RecSession::new("c1", true, true));
        raise(&mgr, tool, serde_json::from_value(input).unwrap());
        let shown = mgr.enrich_all(vec![chat]).remove(0);
        assert_eq!(shown.waiting_text.as_deref(), text, "{tool}");
        mgr.shared.permissions.lock().unwrap().clear("c1");
        let answered = mgr.enrich_all(vec![shown]).remove(0);
        assert_eq!(
            (answered.waiting_reason, answered.waiting_text),
            (None, None),
            "{tool}"
        );
    }
}

#[tokio::test]
async fn a_file_request_names_the_file_from_the_folder_the_session_works_in() {
    for (worktree, file, text) in [
        (None, "/tmp/test/src/a.rs", "Edit src/a.rs"),
        (None, "/tmp/tests/a.rs", "Edit /tmp/tests/a.rs"),
        (Some("/tmp/wt"), "/tmp/wt/src/a.rs", "Edit src/a.rs"),
        (Some("/tmp/wt"), "/tmp/test/a.rs", "Edit /tmp/test/a.rs"),
    ] {
        let mgr = ChatManager::new(FakeDeps::arc());
        let mut chat = working_chat("c1", Some("t"), true);
        chat.worktree_path = worktree.map(str::to_owned);
        seed_active(&mgr, "c1", chat.clone(), RecSession::new("c1", true, true));
        let input = json!({ "file_path": file });
        raise(&mgr, "Edit", serde_json::from_value(input).unwrap());
        let shown = mgr.enrich_all(vec![chat]).remove(0);
        assert_eq!(shown.waiting_text.as_deref(), Some(text), "{worktree:?}");
    }
}

#[tokio::test]
async fn review_only_requests_cannot_be_approved_even_with_an_exact_echo() {
    let long = "a".repeat(81);
    for (tool, command, reason) in [
        ("Edit", "pwd", "permission"),
        ("Bash", long.as_str(), "permission"),
        ("Bash", "pwd\nls", "permission"),
        ("ExitPlanMode", "pwd", "plan"),
        ("AskUserQuestion", "pwd", "question"),
    ] {
        let mgr = ChatManager::new(FakeDeps::arc());
        let chat = working_chat("c1", Some("t"), true);
        seed_active(&mgr, "c1", chat.clone(), RecSession::new("c1", true, true));
        let id = raise_notice(&mgr, tool, command);
        let snapshot = mgr.enrich_all(vec![chat]);
        assert_eq!(snapshot[0].waiting_reason.as_deref(), Some(reason));
        if reason == "plan" {
            assert_eq!(snapshot[0].requires_full_review, Some(true));
        }
        assert!(
            !mgr.answer_notice("c1", &id, ControlBehavior::Allow, Some(command))
                .await,
            "{tool}"
        );
        assert!(mgr.has_pending_permission("c1"));
    }
}

#[path = "chat_manager_tests_granted_mode.rs"]
mod granted_mode;
