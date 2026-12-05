//! `respond_to_permission` — the outbound `control_response` forwards each
//! `updatedPermissions` entry with the destination the CLI declared (#283),
//! instead of rewriting session-scoped updates to `localSettings`.

use super::tests::{read_json, session, spawned_with_stdin};

use mainframe_types::adapter::{
    ControlBehavior, ControlDestination, ControlResponse, ControlRule, ControlUpdate, RuleBehavior,
};
use mainframe_types::settings::PermissionMode;

fn response(updated_permissions: Vec<ControlUpdate>) -> ControlResponse {
    ControlResponse {
        request_id: "req-1".to_string(),
        tool_use_id: "tu-1".to_string(),
        tool_name: Some("Edit".to_string()),
        behavior: ControlBehavior::Allow,
        updated_input: None,
        question_answers: None,
        updated_permissions: Some(updated_permissions),
        message: None,
        execution_mode: None,
        clear_context: None,
        scope: None,
    }
}

#[tokio::test]
async fn always_allow_forwards_a_session_scoped_rule_verbatim() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);

    let update = ControlUpdate::AddRules {
        rules: vec![ControlRule {
            tool_name: "Edit".to_string(),
            rule_content: Some("/tmp/**".to_string()),
        }],
        behavior: RuleBehavior::Allow,
        destination: ControlDestination::Session,
    };
    s.respond_to_permission(response(vec![update]))
        .await
        .unwrap();

    let payload = read_json(&mut rx);
    let emitted = &payload["response"]["response"]["updatedPermissions"][0];
    assert_eq!(emitted["destination"], "session");
    assert_eq!(emitted["type"], "addRules");
}

#[tokio::test]
async fn set_mode_pointed_at_local_settings_is_forwarded_session_scoped() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);

    let update = ControlUpdate::SetMode {
        mode: PermissionMode::AcceptEdits,
        destination: ControlDestination::LocalSettings,
    };
    s.respond_to_permission(response(vec![update]))
        .await
        .unwrap();

    let payload = read_json(&mut rx);
    let emitted = &payload["response"]["response"]["updatedPermissions"][0];
    assert_eq!(emitted["destination"], "session");
    assert_eq!(emitted["mode"], "acceptEdits");
}

#[tokio::test]
async fn a_mode_wider_than_auto_edits_never_reaches_the_cli() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    let rule = ControlUpdate::AddRules {
        rules: vec![ControlRule {
            tool_name: "Edit".to_string(),
            rule_content: None,
        }],
        behavior: RuleBehavior::Allow,
        destination: ControlDestination::Session,
    };
    let set = |mode| ControlUpdate::SetMode {
        mode,
        destination: ControlDestination::Session,
    };
    s.respond_to_permission(response(vec![
        set(PermissionMode::Yolo),
        rule,
        set(PermissionMode::Auto),
    ]))
    .await
    .unwrap();

    let payload = read_json(&mut rx);
    let sent = payload["response"]["response"]["updatedPermissions"]
        .as_array()
        .unwrap();
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0]["type"], "addRules");
}

#[tokio::test]
async fn failed_sidecar_write_still_sends_unchanged_question_input() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    let mut answer = response(vec![]);
    answer.tool_name = Some("AskUserQuestion".into());
    answer.tool_use_id = "invalid synthetic tool id".into();
    let input = serde_json::json!({"answers": {"Color?": ["Blue, matte", "Red"]}});
    answer.updated_input = Some(serde_json::from_value(input.clone()).unwrap());
    answer.question_answers = Some(serde_json::json!({
        "Color?": {"options": ["Red"], "other": "Blue, matte"}
    }));

    s.respond_to_permission(answer).await.unwrap();

    let payload = read_json(&mut rx);
    let forwarded = &payload["response"]["response"];
    assert_eq!(forwarded["updatedInput"], input);
    assert!(forwarded.get("questionAnswers").is_none());
}

#[tokio::test]
async fn reject_edit_sends_a_deny_without_interrupting_the_turn() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    let mut rejection = response(vec![]);
    rejection.behavior = ControlBehavior::Deny;

    s.respond_to_permission(rejection).await.unwrap();

    assert_eq!(
        read_json(&mut rx),
        serde_json::json!({
            "type": "control_response",
            "response": {
                "subtype": "success",
                "request_id": "req-1",
                "response": {
                    "behavior": "deny",
                    "toolUseID": "tu-1",
                    "message": "User denied permission"
                }
            }
        })
    );
}
