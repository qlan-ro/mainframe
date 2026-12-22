//! Resolving an `AskUserQuestion` gate: where the answer string comes
//! from, and what a decline sends instead.

use super::*;

fn setup_ask(
    qid: &str,
    question: &str,
    options: Value,
    id: i64,
) -> (ApprovalHandler, Calls, ControlRequest) {
    let rec = Recorder::new();
    let handler = ApprovalHandler::new(rec.sink());
    handler.set_plan_context(PlanContext {
        plan_mode: false,
        current_turn_plan: None,
    });
    let (respond, calls) = recording_respond();
    handler.handle_request(
        "item/tool/requestUserInput",
        &json!({ "toolCallId": "tcx", "questions": [{ "id": qid, "question": question }], "options": options }),
        RequestId::Number(id),
        respond,
    );
    let request = rec.permissions()[0].clone();
    (handler, calls, request)
}

#[test]
fn ask_user_question_keeps_legacy_free_text_message_passthrough() {
    let (handler, calls, request) = setup_ask(
        "q2",
        "Pick one",
        json!([[{ "label": "A" }], [{ "label": "B" }], [{ "label": "C" }]]),
        8,
    );
    resolve(
        &handler,
        json!({
            "requestId": request.request_id,
            "toolUseId": request.tool_use_id,
            "behavior": "allow",
            "toolName": "AskUserQuestion",
            "message": "B",
        }),
    );
    assert_eq!(first_answer(&calls, "q2"), "B");
}

#[test]
fn ask_user_question_extracts_answer_from_updated_input_answers() {
    let (handler, calls, request) = setup_ask(
        "q3",
        "Which approach?",
        json!([[{ "label": "Option A" }], [{ "label": "Option B" }]]),
        9,
    );
    resolve(
        &handler,
        json!({
            "requestId": request.request_id,
            "toolUseId": request.tool_use_id,
            "behavior": "allow",
            "toolName": "AskUserQuestion",
            "updatedInput": { "answers": { "Which approach?": "Option B" } },
        }),
    );
    assert_eq!(first_answer(&calls, "q3"), "Option B");
}

#[test]
fn ask_user_question_handles_array_selection_from_updated_input() {
    let (handler, calls, request) = setup_ask(
        "q4",
        "Select features",
        json!([[{ "label": "Tests" }], [{ "label": "Docs" }], [{ "label": "CI" }]]),
        10,
    );
    resolve(
        &handler,
        json!({
            "requestId": request.request_id,
            "toolUseId": request.tool_use_id,
            "behavior": "allow",
            "toolName": "AskUserQuestion",
            "updatedInput": { "answers": { "Select features": ["Tests", "CI"] } },
        }),
    );
    assert_eq!(
        calls.lock().unwrap()[0].1["answers"]["q4"],
        json!({ "answers": ["Tests", "CI"] })
    );
}

#[test]
fn an_allow_with_no_answer_sends_no_answer() {
    let rec = Recorder::new();
    let handler = ApprovalHandler::new(rec.sink());
    handler.set_plan_context(PlanContext {
        plan_mode: false,
        current_turn_plan: None,
    });
    let (respond, calls) = recording_respond();
    handler.handle_request(
        "item/tool/requestUserInput",
        &json!({ "toolCallId": "tc5", "questions": [{ "id": "q5", "question": "Any input?" }] }),
        RequestId::Number(11),
        respond,
    );
    let request = rec.permissions()[0].clone();
    // An allow carrying no answer data names no answer, so Codex gets none
    // rather than an empty string the user never typed.
    resolve(
        &handler,
        json!({
            "requestId": request.request_id,
            "toolUseId": request.tool_use_id,
            "behavior": "allow",
            "toolName": "AskUserQuestion",
        }),
    );
    assert_eq!(calls.lock().unwrap()[0].1, json!({ "answers": {} }));
}

#[test]
fn reject_on_request_user_input_sends_no_answer() {
    let (handler, calls, request) = setup_ask(
        "q1",
        "Proceed?",
        json!([[{ "label": "Yes" }], [{ "label": "No" }]]),
        20,
    );
    resolve(
        &handler,
        json!({
            "requestId": request.request_id,
            "toolUseId": request.tool_use_id,
            "behavior": "deny",
            "toolName": "AskUserQuestion",
        }),
    );
    assert_eq!(calls.lock().unwrap()[0].1, json!({ "answers": {} }));
}

/// Choices sent in the legacy top-level list would otherwise reach no client:
/// the facade offers a question's choices from the question alone.
#[test]
fn a_lone_legacy_question_carries_the_top_level_choices() {
    let (_, _, request) = setup_ask(
        "q1",
        "Proceed?",
        json!([[{ "label": "Yes" }], [{ "label": "  " }], [{ "label": "No" }]]),
        21,
    );
    assert!(request.options.is_none());
    assert_eq!(
        request.input["questions"],
        json!([{ "id": "q1", "question": "Proceed?", "options": [{ "label": "Yes" }, { "label": "No" }] }])
    );
}
