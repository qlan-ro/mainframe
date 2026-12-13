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
    let suggestion = json!([{"type": "setMode", "mode": "acceptEdits", "destination": "session"}]);
    let request = ControlRequest {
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
    for (options, option, behavior, scope, input) in [
        (Value::Null, OPTION_ALLOW_ONCE, Allow, None, None),
        (Value::Null, OPTION_ALLOW_ALWAYS, Allow, session, None),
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
        assert_eq!(
            control.updated_input.map(|input| json!(input)),
            input,
            "{option}"
        );
    }
    let unknown = answer(Value::Null, "some-future-option", Value::Null);
    let error = GateAnswerError::UnknownOption("some-future-option".into());
    assert_eq!(unknown.unwrap_err(), error, "never an approval");
    let cancelled = serde_json::from_value(fixture("permission.response-cancelled")).unwrap();
    let cancelled = parse_answer(&control_request(), cancelled);
    assert_eq!(cancelled.unwrap_err(), GateAnswerError::Cancelled);
}

/// A rich answer stands on its request id. The option it names, if one was
/// offered, adds its scope but never vetoes it.
#[test]
fn a_rich_answer_stands_on_its_request_id() {
    let rich = || fixture("permission.response-rich")["_meta"].clone();
    let mut stale = rich();
    stale["_mainframe.dev"]["controlResponse"]["requestId"] = json!("some-other-request");
    let option = |kind: &str| json!([{"optionId": "choice", "name": "Choice", "kind": kind}]);
    let session = Some(PermissionScope::Session);
    let dry_run = Some(json!({"command": "rm -rf /tmp/scratch --dry-run"}));
    for (case, options, named, meta, scope, input) in [
        (
            "as sent",
            Value::Null,
            OPTION_ALLOW_ONCE,
            rich(),
            None,
            dry_run.clone(),
        ),
        (
            "no offered option named",
            option("allow_once"),
            "allow-once",
            rich(),
            None,
            dry_run.clone(),
        ),
        (
            "a reject option named",
            option("reject_once"),
            "choice",
            rich(),
            None,
            dry_run.clone(),
        ),
        (
            "an allow-always option named",
            option("allow_always"),
            "choice",
            rich(),
            session,
            dry_run,
        ),
        (
            "for another request, so the plain mapping",
            Value::Null,
            OPTION_ALLOW_ONCE,
            stale,
            None,
            None,
        ),
    ] {
        let control = answer(options, named, meta).unwrap();
        assert_eq!(control.request_id, "req_001", "{case}");
        assert_eq!(
            (control.behavior, control.scope),
            (ControlBehavior::Allow, scope),
            "{case}"
        );
        assert_eq!(
            control.updated_input.map(|input| json!(input)),
            input,
            "{case}"
        );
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
