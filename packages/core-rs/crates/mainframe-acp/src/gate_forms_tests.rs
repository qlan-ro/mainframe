use std::collections::HashMap;

use mainframe_types::adapter::ControlBehavior;
use serde_json::json;

use super::*;

fn asking(tool_use_id: &str) -> ControlRequest {
    ControlRequest {
        request_id: "req_1".into(),
        tool_name: "AskUserQuestion".into(),
        tool_use_id: tool_use_id.into(),
        input: HashMap::from([(
            "questions".into(),
            json!([
                {"question": "Which store?", "header": "Store",
                 "options": [{"label": "Postgres", "description": "Shared"}, {"label": "SQLite"}]},
                {"id": "checks", "question": "Which checks?", "multiSelect": true, "isOther": false,
                 "options": [{"label": "Lint"}]},
            ]),
        )]),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

fn form(request: &ControlRequest) -> Value {
    let questions = gate_questions::read(request).unwrap();
    let id = RequestId::String("gate-req_1".into());
    build_request("chat_1", id, request, &questions)
        .params
        .unwrap()
}

/// The pinned form-mode shape: one field per question with its constraints,
/// an "Other" field where the question takes free text, and the map back.
#[test]
fn a_question_goes_out_as_a_form_mode_elicitation() {
    let params = form(&asking("toolu_1"));
    assert_eq!(params["mode"], "form");
    assert_eq!(params["sessionId"], "chat_1");
    assert_eq!(params["toolCallId"], "tool:toolu_1");
    assert_eq!(params["message"], "The agent has 2 questions");
    assert_eq!(
        params["requestedSchema"],
        json!({"type": "object", "properties": {
            "q0": {"type": "string", "title": "Store", "description": "Which store?", "oneOf": [
                {"const": "Postgres", "title": "Postgres", "description": "Shared"},
                {"const": "SQLite", "title": "SQLite"}]},
            "q0_other": Question::other_property(),
            "checks": {"type": "array", "title": "Which checks?",
                "items": {"anyOf": [{"const": "Lint", "title": "Lint"}]}},
        }})
    );
    let carried = &params["_meta"]["_mainframe.dev"];
    assert_eq!(
        carried["questionFields"],
        json!([{"field": "q0", "other": "q0_other"}, {"field": "checks", "other": null}])
    );
    assert_eq!(carried["controlRequest"]["requestId"], "req_1");
    assert!(
        form(&asking("req_1")).get("toolCallId").is_none(),
        "synthetic id"
    );
}

#[test]
fn accept_answers_decline_skips_and_cancel_is_a_dismissal() {
    let request = asking("toolu_1");
    let accepted = parse_answer(
        &request,
        ElicitationAction::Accept {
            content: json!({"checks": ["Lint"]}).as_object().cloned(),
        },
    )
    .unwrap();
    assert_eq!(accepted.behavior, ControlBehavior::Allow);
    assert_eq!(
        accepted.updated_input.unwrap()["answers"],
        json!({"checks": ["Lint"]})
    );
    let declined = parse_answer(&request, ElicitationAction::Decline).unwrap();
    assert_eq!(declined.behavior, ControlBehavior::Deny);
    let empty = parse_answer(&request, ElicitationAction::Accept { content: None }).unwrap();
    assert_eq!(empty.behavior, ControlBehavior::Deny, "nothing answered");
    assert_eq!(
        parse_answer(&request, ElicitationAction::Cancel),
        Err(GateAnswerError::Cancelled)
    );
}
