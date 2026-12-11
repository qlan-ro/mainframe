//! A Codex question drawn live and rebuilt from history must be the same
//! `AskUserQuestion` call and result, in the same place in the same turn.
//! The live half runs through the session's real handlers; the history half
//! through the splice and conversion `build_history` uses.
use super::test_support::{Drawn, handlers, session};
use super::*;
use crate::types::{RequestId, ThreadReadTurn};
use mainframe_display::ToolResultDecoders as _;
use mainframe_types::chat::{MessageContent, MessageContentNode};
use mainframe_types::display::AskUserQuestionAnswer;
use mainframe_types::transcript_presentation::{PRESENTATION_CONTEXT_KEY, TranscriptPresentation};
use std::path::Path;

fn questions() -> Value {
    json!([
        { "id": "format", "header": "Export", "question": "Format?", "isOther": true,
          "options": [{ "label": "MP4", "description": "" }, { "label": "GIF", "description": "" }] },
        { "id": "ship", "header": "Ship", "question": "Ship today?",
          "options": [{ "label": "Yes", "description": "" }, { "label": "No", "description": "" }] },
    ])
}

/// Two questions with distinct Codex ids and the same text.
fn twins() -> Value {
    let options =
        json!([{ "label": "Staging", "description": "" }, { "label": "Prod", "description": "" }]);
    json!([
        { "id": "deploy_env", "question": "Which environment?", "options": options },
        { "id": "test_env", "question": "Which environment?", "options": options },
    ])
}

/// The turn's own items; the questions asked between the two answers are not
/// among them, as Codex's `thread/read` returns it.
fn items() -> [Value; 3] {
    [
        json!({"type":"userMessage","id":"u1","content":[{"type":"text","text":"Export it"}]}),
        json!({"type":"agentMessage","id":"a1","text":"Let me ask."}),
        json!({"type":"agentMessage","id":"a2","text":"Thanks."}),
    ]
}

/// Asks both question sets live, one after the other between the two agent
/// messages. The viewer skips one question of each.
fn ask_live(root: &Path) -> Arc<Drawn> {
    let session = session();
    session.set_scan_deps(CodexScanDeps {
        question_records: Some(root.to_path_buf()),
        ..CodexScanDeps::default()
    });
    let sink = Arc::new(Drawn::default());
    *session.sink.lock().unwrap() = sink.clone();
    let handlers = handlers(&session);
    let notify = |method: &str, params: Value| (handlers.on_notification)(method.into(), params);
    let item = |item: Value| {
        for method in ["item/started", "item/completed"] {
            let params = json!({ "threadId": "parent", "turnId": "turn-1", "item": item });
            notify(method, params);
        }
    };
    let ask = |call: &str, questions: Value, answers: Value, structured: Value| {
        let params = json!({
            "threadId": "parent", "turnId": "turn-1", "itemId": call, "questions": questions,
        });
        let method = "item/tool/requestUserInput";
        (handlers.on_request)(method.into(), params, RequestId::String(call.into()));
        let request = sink.permissions.lock().unwrap().pop().unwrap();
        let response: ControlResponse = serde_json::from_value(json!({
            "requestId": request.request_id,
            "toolUseId": request.tool_use_id,
            "toolName": "AskUserQuestion",
            "behavior": "allow",
            "updatedInput": { "answers": answers },
            "questionAnswers": structured,
        }))
        .unwrap();
        session.respond_inner(&response).unwrap();
    };
    notify("thread/started", json!({"thread":{"id":"parent"}}));
    let turn = json!({"threadId":"parent","turn":{"id":"turn-1"}});
    notify("turn/started", turn);
    let [prompt, before, after] = items();
    item(prompt);
    item(before);
    ask(
        "call-1",
        questions(),
        json!({ "format": "GIF" }),
        json!({ "format": { "options": ["GIF"], "notes": "loop it" } }),
    );
    ask(
        "call-2",
        twins(),
        json!({ "test_env": "Prod" }),
        json!({ "test_env": { "options": ["Prod"] } }),
    );
    item(after);
    drop(handlers);
    sink
}

fn reload(root: &Path) -> Vec<ChatMessage> {
    let turn = json!({ "id": "turn-1", "status": "completed", "items": items() });
    let turns: Vec<ThreadReadTurn> = serde_json::from_value(json!([turn])).unwrap();
    let spliced = crate::question_record::splice(&turns, root).expect("the record is kept");
    let (children, agents) = Default::default();
    crate::presentation_history::convert_turns(&spliced, "parent", &children, &agents)
}

/// The one answered question of a kept result: its id, text, picks and notes.
fn answered(message: &ChatMessage, questions: Value) -> AskUserQuestionAnswer {
    let MessageContent::Node(MessageContentNode::ToolResult { content, .. }) = &message.content[0]
    else {
        panic!("a tool result");
    };
    let input = [("questions".to_string(), questions)].into();
    let envelope: Value = serde_json::from_str(content).unwrap();
    let answers = mainframe_display::decoders::MainframeDecoders
        .ask_user_question(content, Some(&input), Some(&envelope))
        .unwrap();
    let [answer] = answers
        .try_into()
        .expect("the skipped question is left out");
    answer
}

#[test]
fn a_reload_draws_the_questions_live_drew_in_the_same_place_with_their_answers() {
    let dir = tempfile::tempdir().unwrap();
    let live = ask_live(dir.path());
    let history = reload(dir.path());

    let (messages, results) = (live.messages.lock().unwrap(), live.results.lock().unwrap());
    let live_ids: Vec<_> = messages.iter().map(|m| m.0.as_str()).collect();
    assert_eq!(live_ids, ["a1", "call-1", "call-2", "a2"]);
    let ids: Vec<_> = history.iter().map(|m| m.id.as_str()).collect();
    let calls = ["call-1", "call-1:result", "call-2", "call-2:result"];
    assert_eq!(ids, [&["u1", "a1"], &calls[..], &["a2"]].concat());
    for (n, (call, result)) in [(2, 3), (4, 5)].into_iter().enumerate() {
        assert_eq!(history[call].content, messages[n + 1].1);
        assert_eq!(history[result].content, results[n].1);
        assert_eq!(history[result].id, results[n].0);
    }
    let context = history[2].metadata.as_ref().unwrap()[PRESENTATION_CONTEXT_KEY].clone();
    let context: TranscriptPresentation = serde_json::from_value(context).unwrap();
    assert_eq!(messages[1].2.as_ref().unwrap().turn_id, context.turn_id);

    let format = answered(&history[3], questions());
    assert_eq!(format.question.as_str(), "Format?");
    let choices = format.choices.as_ref().unwrap();
    let choices: Vec<_> = choices.iter().map(|c| c.as_str()).collect();
    assert_eq!(choices, ["GIF"]);
    assert_eq!(format.notes.as_deref(), Some("loop it"));
    let twin = answered(&history[5], twins());
    assert_eq!(twin.question_id.as_deref(), Some("test_env"));
    let labels: Vec<_> = twin.answer.iter().map(|c| c.as_str()).collect();
    assert_eq!(labels, ["Prod"]);
}
