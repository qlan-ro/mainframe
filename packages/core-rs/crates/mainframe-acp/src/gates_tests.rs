use std::collections::HashMap;

use mainframe_types::acp::jsonrpc::RequestId;
use serde_json::{Value, json};

use super::*;

#[path = "gates_tests_offered_options_tests.rs"]
mod offered_options_tests;

fn fixture(name: &str) -> Value {
    let text = match name {
        "permission.request" => {
            include_str!("../../mainframe-types/tests/fixtures/acp/permission.request.json")
        }
        "permission.response-rich" => {
            include_str!("../../mainframe-types/tests/fixtures/acp/permission.response-rich.json")
        }
        "permission.response-cancelled" => include_str!(
            "../../mainframe-types/tests/fixtures/acp/permission.response-cancelled.json"
        ),
        other => panic!("unknown fixture: {other}"),
    };
    serde_json::from_str(text).unwrap()
}

fn control_request() -> ControlRequest {
    ControlRequest {
        request_id: "req_001".into(),
        tool_name: "Bash".into(),
        tool_use_id: "toolu_01A".into(),
        input: HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

fn control_request_with_suggestions(
    suggestions: Vec<mainframe_types::adapter::ControlUpdate>,
) -> ControlRequest {
    ControlRequest {
        suggestions,
        ..control_request()
    }
}

/// The answer to a gate offering `options` (the adapter's own list, or `None`
/// for Claude's own three) that names `option` and carries `meta`.
fn answer(options: Value, option: &str, meta: Value) -> Result<ControlResponse, GateAnswerError> {
    let suggestion = json!([
        {"type": "setMode", "mode": "acceptEdits", "destination": "session"},
        {"type": "futureUpdate"}
    ]);
    let request = ControlRequest {
        input: HashMap::from([("command".into(), json!("pwd"))]),
        options: serde_json::from_value(options).unwrap(),
        ..control_request_with_suggestions(serde_json::from_value(suggestion).unwrap())
    };
    let outcome = json!({"outcome": "selected", "optionId": option});
    let response = json!({"outcome": outcome, "_meta": meta});
    parse_answer(&request, serde_json::from_value(response).unwrap())
}

/// The rich gate cards render the raw `ControlRequest` (input, suggestions), so
/// the request carries it whole under the extension namespace.
#[test]
fn build_request_carries_the_full_control_request_in_meta() {
    let id = RequestId::String("gate-req_001".into());
    let params = build_request("chat_9f2a3b1c", id, &control_request()).params;
    let carried = &params.unwrap()["_meta"]["_mainframe.dev"]["controlRequest"];
    let carried: ControlRequest = serde_json::from_value(carried.clone()).unwrap();
    assert_eq!(carried, control_request());
}

#[test]
fn a_plain_answer_is_the_offered_option_it_names() {
    use ControlBehavior::{Allow, Deny};
    let question = json!([{"optionId": "q1-yes", "name": "Yes", "kind": "allow_once",
        "_meta": {"_mainframe.dev": {"updatedInput": {"answers": ["Yes"]}}}}]);
    let session = Some(PermissionScope::Session);
    let original = Some(json!({"command": "pwd"}));
    for (options, option, behavior, scope, input) in [
        (
            Value::Null,
            OPTION_ALLOW_ONCE,
            Allow,
            None,
            original.clone(),
        ),
        (Value::Null, OPTION_ALLOW_ALWAYS, Allow, session, original),
        (Value::Null, OPTION_REJECT_ONCE, Deny, None, None),
        (
            question,
            "q1-yes",
            Allow,
            None,
            Some(json!({"answers": ["Yes"]})),
        ),
    ] {
        let control = answer(options, option, Value::Null).unwrap();
        assert_eq!(
            (control.request_id, control.tool_use_id),
            ("req_001".into(), "toolu_01A".into()),
            "{option}"
        );
        assert_eq!(
            (control.behavior, control.scope),
            (behavior, scope),
            "{option}"
        );
        let edit = json!({"type": "setMode", "mode": "acceptEdits", "destination": "session"});
        let saved = (option == OPTION_ALLOW_ALWAYS).then_some(vec![edit]);
        assert_eq!(json!(control.updated_permissions), json!(saved), "{option}");
        assert_eq!(
            control.updated_input.map(|input| json!(input)),
            input,
            "{option}"
        );
    }
}

#[test]
fn unknown_or_cancelled_options_never_approve() {
    let unknown = answer(Value::Null, "some-future-option", Value::Null);
    let error = GateAnswerError::UnknownOption("some-future-option".into());
    assert_eq!(unknown.unwrap_err(), error, "never an approval");
    let cancelled = serde_json::from_value(fixture("permission.response-cancelled")).unwrap();
    let cancelled = parse_answer(&control_request(), cancelled);
    assert_eq!(cancelled.unwrap_err(), GateAnswerError::Cancelled);
}

/// A rich answer refines the option it names and never replaces it: the
/// named option must be offered and agree with the rich behavior.
#[test]
fn a_rich_answer_refines_but_never_replaces_the_selected_option() {
    let rich = || fixture("permission.response-rich")["_meta"].clone();
    let mut stale = rich();
    stale["_mainframe.dev"]["controlResponse"]["requestId"] = json!("some-other-request");
    let option = |kind: &str| json!([{"optionId": "choice", "name": "Choice", "kind": kind}]);
    let dry_run = Some(json!({"command": "rm -rf /tmp/scratch --dry-run"}));
    let allowed = |scope, input| Ok((ControlBehavior::Allow, scope, input));
    for (case, options, named, meta, expected) in [
        (
            "as sent",
            Value::Null,
            OPTION_ALLOW_ONCE,
            rich(),
            allowed(None, dry_run.clone()),
        ),
        (
            "an allow-always option",
            option("allow_always"),
            "choice",
            rich(),
            allowed(Some(PermissionScope::Session), dry_run.clone()),
        ),
        (
            "for another request, so the option alone",
            Value::Null,
            OPTION_ALLOW_ONCE,
            stale,
            allowed(None, Some(json!({"command": "pwd"}))),
        ),
        (
            "naming an option never offered",
            option("allow_once"),
            "allow-once",
            rich(),
            Err(GateAnswerError::UnknownOption("allow-once".into())),
        ),
        (
            "an allow naming a reject option",
            option("reject_once"),
            "choice",
            rich(),
            Err(GateAnswerError::Conflicting("choice".into())),
        ),
    ] {
        let outcome = answer(options, named, meta).map(|control| {
            let input = control.updated_input.map(|input| json!(input));
            (control.behavior, control.scope, input)
        });
        assert_eq!(outcome, expected, "{case}");
    }
}

/// Saving rules is an "always" effect: a rich answer can't attach one to a
/// one-time option.
#[test]
fn only_an_allow_always_option_saves_the_rules_a_rich_answer_sends() {
    let mut meta = fixture("permission.response-rich")["_meta"].clone();
    meta["_mainframe.dev"]["controlResponse"]["updatedPermissions"] =
        json!([{"type": "setMode", "mode": "acceptEdits", "destination": "session"}]);
    let once = answer(Value::Null, OPTION_ALLOW_ONCE, meta.clone()).unwrap();
    let always = answer(Value::Null, OPTION_ALLOW_ALWAYS, meta).unwrap();
    assert_eq!(once.updated_permissions, None);
    assert_eq!(always.updated_permissions.map(|saved| saved.len()), Some(1));
}

/// The subject only correlates the gate with its transcript tool call; a
/// synthetic tool id names no tool call at all.
#[test]
fn the_subject_names_the_real_tool_call_and_nothing_else() {
    let id = RequestId::String("gate-req_001".into());
    let params = build_request("chat_9f2a3b1c", id.clone(), &control_request()).params;
    assert_eq!(
        params.unwrap()["subject"],
        json!({"type": "tool_call", "toolCall": {"toolCallId": "tool:toolu_01A"}})
    );
    for synthetic in ["", "req_001"] {
        let request = ControlRequest {
            tool_use_id: synthetic.into(),
            ..control_request()
        };
        let params = build_request("chat_9f2a3b1c", id.clone(), &request).params;
        assert!(params.unwrap().get("subject").is_none(), "{synthetic:?}");
    }
}

/// A form goes only to a client that renders forms, and only for a question.
#[test]
fn only_a_question_to_a_form_client_goes_out_as_a_form() {
    let question = ControlRequest {
        tool_name: "AskUserQuestion".into(),
        input: HashMap::from([("questions".into(), json!([{"question": "Which?"}]))]),
        ..control_request()
    };
    for (request, forms, kind, method) in [
        (&question, true, GateKind::Form, "elicitation/create"),
        (
            &question,
            false,
            GateKind::Permission,
            "session/request_permission",
        ),
        (
            &control_request(),
            true,
            GateKind::Permission,
            "session/request_permission",
        ),
    ] {
        let (presented, frame) = present("chat_9f2a3b1c", request, forms);
        assert_eq!((presented, frame.method.as_str()), (kind, method));
        assert_eq!(frame.id, Some(RequestId::String("gate-req_001".into())));
    }
    let malformed = parse_reply(GateKind::Permission, &control_request(), json!({"x": 1}));
    assert!(matches!(malformed, Err(GateAnswerError::Malformed(_))));
}

/// The facade logs a refused answer, which may hold a password typed into a form.
#[test]
fn a_refused_form_answer_never_repeats_what_the_user_typed() {
    let question = ControlRequest {
        tool_name: "AskUserQuestion".into(),
        input: HashMap::from([(
            "questions".into(),
            json!([{"question": "Token?", "options": [{"label": "Skip"}]}]),
        )]),
        ..control_request()
    };
    for reply in [
        json!({"action": "accept", "content": {"q0": "hunter2"}}),
        json!({"action": "accept", "content": "hunter2"}),
    ] {
        let refused = parse_reply(GateKind::Form, &question, reply.clone()).unwrap_err();
        assert!(!format!("{refused:?}").contains("hunter2"), "{reply}");
    }
}

#[test]
fn a_rich_approval_preserves_the_specific_provider_choice() {
    let offered = json!([{"optionId":"reviewed-2","name":"Allow in workspace","kind":"allow_once",
        "_meta":{"_mainframe.dev":{"updatedInput":{"acpOptionId":"reviewed-2"}}}}]);
    let response = answer(
        offered,
        "reviewed-2",
        fixture("permission.response-rich")["_meta"].clone(),
    )
    .unwrap();
    assert_eq!(
        response.updated_input.unwrap().get("acpOptionId"),
        Some(&json!("reviewed-2"))
    );
}
