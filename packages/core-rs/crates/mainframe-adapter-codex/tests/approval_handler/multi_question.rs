//! A `requestUserInput` with several questions: each Codex question id gets
//! the answer given to that question, and a skipped question gets none.
//! The request uses Codex's own shape (`questions[].options`, no top-level
//! `options`), as `ToolRequestUserInputParams` defines it.

use super::*;

fn ask_three() -> (ApprovalHandler, Calls, ControlRequest) {
    let rec = Recorder::new();
    let handler = ApprovalHandler::new(rec.sink());
    handler.set_plan_context(PlanContext::default());
    let (respond, calls) = recording_respond();
    handler.handle_request(
        "item/tool/requestUserInput",
        &json!({
            "threadId": "thread-1",
            "turnId": "turn-1",
            "itemId": "call-1",
            "questions": [
                { "id": "format", "header": "Export", "question": "Format?", "isOther": true,
                  "options": [{ "label": "MP4", "description": "" }, { "label": "GIF", "description": "" }] },
                { "id": "tags", "header": "Tags", "question": "Tags?", "isOther": true,
                  "options": [{ "label": "a", "description": "" }, { "label": "b", "description": "" }] },
                { "id": "ship", "header": "Ship", "question": "Ship today?",
                  "options": [{ "label": "Yes", "description": "" }, { "label": "No", "description": "" }] },
            ],
        }),
        RequestId::Number(30),
        respond,
    );
    let request = rec.permissions()[0].clone();
    (handler, calls, request)
}

#[test]
fn each_question_gets_its_own_answer_and_a_skipped_one_gets_none() {
    let (handler, calls, request) = ask_three();
    resolve(
        &handler,
        decision_for(
            &request,
            json!({
                "behavior": "allow",
                "toolName": "AskUserQuestion",
                "updatedInput": { "answers": { "Format?": "GIF", "Tags?": ["a", "matte"] } },
                "questionAnswers": {
                    "Format?": { "options": ["GIF"], "notes": "loop it" },
                    "Tags?": { "options": ["a"], "other": "matte" },
                },
            }),
        ),
    );
    // Codex's own client writes a note as a `user_note: ` entry in the list.
    assert_eq!(
        calls.lock().unwrap()[0].1,
        json!({ "answers": {
            "format": { "answers": ["GIF", "user_note: loop it"] },
            "tags": { "answers": ["a", "matte"] },
        } })
    );
}

#[test]
fn answers_keyed_by_question_text_alone_reach_their_own_ids() {
    // An external client answers with `updatedInput.answers` and no
    // `questionAnswers`; a note travels as the CLI's `annotations`.
    let (handler, calls, request) = ask_three();
    resolve(
        &handler,
        decision_for(
            &request,
            json!({
                "behavior": "allow",
                "toolName": "AskUserQuestion",
                "updatedInput": {
                    "answers": { "Ship today?": "No", "Format?": "MP4" },
                    "annotations": { "Ship today?": { "notes": "after the review" } },
                },
            }),
        ),
    );
    assert_eq!(
        calls.lock().unwrap()[0].1,
        json!({ "answers": {
            "format": { "answers": ["MP4"] },
            "ship": { "answers": ["No", "user_note: after the review"] },
        } })
    );
}

#[test]
fn a_bare_message_answers_no_question_of_several() {
    let (handler, calls, request) = ask_three();
    resolve(
        &handler,
        decision_for(
            &request,
            json!({ "behavior": "allow", "toolName": "AskUserQuestion", "message": "GIF" }),
        ),
    );
    assert_eq!(calls.lock().unwrap()[0].1, json!({ "answers": {} }));
}

/// Two questions with distinct Codex ids and the same text, as Codex may ask.
fn ask_twins() -> (ApprovalHandler, Calls, ControlRequest) {
    let rec = Recorder::new();
    let handler = ApprovalHandler::new(rec.sink());
    handler.set_plan_context(PlanContext::default());
    let (respond, calls) = recording_respond();
    let options =
        json!([{ "label": "Staging", "description": "" }, { "label": "Prod", "description": "" }]);
    handler.handle_request(
        "item/tool/requestUserInput",
        &json!({
            "threadId": "thread-1",
            "turnId": "turn-1",
            "itemId": "call-2",
            "questions": [
                { "id": "deploy_env", "header": "Deploy", "question": "Which environment?", "options": options },
                { "id": "test_env", "header": "Tests", "question": "Which environment?", "options": options },
            ],
        }),
        RequestId::Number(31),
        respond,
    );
    let request = rec.permissions()[0].clone();
    (handler, calls, request)
}

#[test]
fn twin_questions_each_get_their_own_choice() {
    // The gate keys a question that has a Codex id by that id.
    let (handler, calls, request) = ask_twins();
    resolve(
        &handler,
        decision_for(
            &request,
            json!({
                "behavior": "allow",
                "toolName": "AskUserQuestion",
                "updatedInput": { "answers": { "deploy_env": "Prod", "test_env": "Staging" } },
                "questionAnswers": {
                    "deploy_env": { "options": ["Prod"] },
                    "test_env": { "options": ["Staging"] },
                },
            }),
        ),
    );
    assert_eq!(
        calls.lock().unwrap()[0].1,
        json!({ "answers": {
            "deploy_env": { "answers": ["Prod"] },
            "test_env": { "answers": ["Staging"] },
        } })
    );
}

#[test]
fn a_skipped_twin_gets_no_answer() {
    let (handler, calls, request) = ask_twins();
    resolve(
        &handler,
        decision_for(
            &request,
            json!({
                "behavior": "allow",
                "toolName": "AskUserQuestion",
                "updatedInput": { "answers": { "test_env": "Prod" } },
                "questionAnswers": { "test_env": { "options": ["Prod"] } },
            }),
        ),
    );
    assert_eq!(
        calls.lock().unwrap()[0].1,
        json!({ "answers": { "test_env": { "answers": ["Prod"] } } })
    );
}
