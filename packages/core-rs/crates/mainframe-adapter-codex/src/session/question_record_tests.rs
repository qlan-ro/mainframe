//! A Codex question drawn live and rebuilt from history must be the same
//! `AskUserQuestion` call and result, in the same place in the same turn.
//! The live half runs through the session's real handlers; the history half
//! through the splice and conversion `build_history` uses.
#![allow(clippy::unwrap_used, reason = "test assertions")]

use super::*;
use crate::types::RequestId;
use mainframe_adapter_api::ControlRequest;
use mainframe_display::ToolResultDecoders as _;
use mainframe_types::adapter::MessageMetadata;
use mainframe_types::chat::MessageContent;
use mainframe_types::transcript_presentation::{PRESENTATION_CONTEXT_KEY, TranscriptPresentation};

/// A drawn message: its vendor id, content and turn.
type DrawnMessage = (String, Vec<MessageContent>, Option<TranscriptPresentation>);

#[derive(Default)]
struct Drawn {
    messages: Mutex<Vec<DrawnMessage>>,
    results: Mutex<Vec<(String, Vec<MessageContent>)>>,
    permissions: Mutex<Vec<ControlRequest>>,
}
impl SessionSink for Drawn {
    mainframe_adapter_api::forward_session_sink!(
        on_init,
        on_result,
        on_error,
        on_compact,
        on_compact_start,
        on_context_usage,
        on_plan_file,
        on_skill_file,
        on_queued_processed,
        on_todo_update,
        on_pr_detected,
        on_cli_message,
        on_skill_loaded,
        on_subagent_child
    );
    fn on_exit(&self, _code: Option<i32>) {}
    fn on_message(&self, content: Vec<MessageContent>, meta: Option<MessageMetadata>) {
        let id = meta.and_then(|m| m.vendor_id).unwrap_or_default();
        self.messages.lock().unwrap().push((id, content, None));
    }
    fn on_message_with_presentation(
        &self,
        content: Vec<MessageContent>,
        meta: Option<MessageMetadata>,
        context: TranscriptPresentation,
    ) {
        let id = meta.and_then(|m| m.vendor_id).unwrap_or_default();
        self.messages
            .lock()
            .unwrap()
            .push((id, content, Some(context)));
    }
    fn on_tool_result(&self, content: Vec<MessageContent>, vendor_id: Option<String>) {
        self.results
            .lock()
            .unwrap()
            .push((vendor_id.unwrap_or_default(), content));
    }
    fn on_permission(&self, request: ControlRequest) {
        self.permissions.lock().unwrap().push(request);
    }
}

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

fn answer(session: &CodexSession, request: &ControlRequest, answers: Value, structured: Value) {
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
}

fn item(handlers: &JsonRpcHandlers, turn: &str, item: Value) {
    for method in ["item/started", "item/completed"] {
        (handlers.on_notification)(
            method.into(),
            json!({ "threadId": "parent", "turnId": turn, "item": item }),
        );
    }
}

/// Ask and answer two questions live, one after the other between two agent
/// messages: the second asks twin questions and the viewer skips the first.
fn ask_live(root: &std::path::Path) -> Arc<Drawn> {
    let session = CodexSession::new(
        SessionOptions {
            project_path: "/tmp".into(),
            chat_id: None,
            mainframe_chat_id: "chat".into(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        ResolvedPath::from_value("/usr/bin:/bin"),
        Arc::new(BackgroundTaskTracker::new()),
    );
    session.set_scan_deps(CodexScanDeps {
        question_records: Some(root.to_path_buf()),
        ..CodexScanDeps::default()
    });
    let sink = Arc::new(Drawn::default());
    *session.sink.lock().unwrap() = sink.clone();
    let approval = Arc::new(ApprovalHandler::new(sink.clone()));
    *session.approval_handler.lock().unwrap() = Some(approval.clone());
    let handlers = session.build_handlers(approval);
    (handlers.on_notification)("thread/started".into(), json!({"thread":{"id":"parent"}}));
    (handlers.on_notification)(
        "turn/started".into(),
        json!({"threadId":"parent","turn":{"id":"turn-1"}}),
    );
    item(
        &handlers,
        "turn-1",
        json!({"type":"userMessage","id":"u1","content":[{"type":"text","text":"Export it"}]}),
    );
    item(
        &handlers,
        "turn-1",
        json!({"type":"agentMessage","id":"a1","text":"Let me ask."}),
    );
    (handlers.on_request)(
        "item/tool/requestUserInput".into(),
        json!({ "threadId": "parent", "turnId": "turn-1", "itemId": "call-1", "questions": questions() }),
        RequestId::Number(7),
    );
    let request = sink.permissions.lock().unwrap()[0].clone();
    answer(
        &session,
        &request,
        json!({ "format": "GIF" }),
        json!({ "format": { "options": ["GIF"], "notes": "loop it" } }),
    );
    (handlers.on_request)(
        "item/tool/requestUserInput".into(),
        json!({ "threadId": "parent", "turnId": "turn-1", "itemId": "call-2", "questions": twins() }),
        RequestId::Number(8),
    );
    let request = sink.permissions.lock().unwrap()[1].clone();
    answer(
        &session,
        &request,
        json!({ "test_env": "Prod" }),
        json!({ "test_env": { "options": ["Prod"] } }),
    );
    item(
        &handlers,
        "turn-1",
        json!({"type":"agentMessage","id":"a2","text":"Thanks."}),
    );
    sink
}

fn reload(root: &std::path::Path) -> Vec<ChatMessage> {
    let turns: Vec<crate::types::ThreadReadTurn> = serde_json::from_value(json!([
        { "id": "turn-1", "status": "completed", "items": [
            {"type":"userMessage","id":"u1","content":[{"type":"text","text":"Export it"}]},
            {"type":"agentMessage","id":"a1","text":"Let me ask."},
            {"type":"agentMessage","id":"a2","text":"Thanks."},
        ] }
    ]))
    .unwrap();
    let spliced = crate::question_record::splice(&turns, root).expect("the record is kept");
    crate::presentation_history::convert_turns(
        &spliced,
        "parent",
        &Default::default(),
        &std::collections::HashMap::new(),
    )
}

#[test]
fn a_reload_draws_the_question_live_drew_in_the_same_place() {
    let dir = tempfile::tempdir().unwrap();
    let live = ask_live(dir.path());
    let history = reload(dir.path());

    let live_ids: Vec<_> = live
        .messages
        .lock()
        .unwrap()
        .iter()
        .map(|m| m.0.clone())
        .collect();
    assert_eq!(live_ids, ["a1", "call-1", "call-2", "a2"]);
    let history_ids: Vec<_> = history.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(
        history_ids,
        [
            "u1",
            "a1",
            "call-1",
            "call-1:result",
            "call-2",
            "call-2:result",
            "a2"
        ]
    );

    let (_, live_call, live_turn) = live.messages.lock().unwrap()[1].clone();
    assert_eq!(history[2].content, live_call);
    let history_turn: TranscriptPresentation = serde_json::from_value(
        history[2].metadata.as_ref().unwrap()[PRESENTATION_CONTEXT_KEY].clone(),
    )
    .unwrap();
    assert_eq!(live_turn.unwrap().turn_id, history_turn.turn_id);

    let results = live.results.lock().unwrap();
    assert_eq!(results[0].0, "call-1:result");
    assert_eq!(history[3].content, results[0].1);
    assert_eq!(history[4].content, live.messages.lock().unwrap()[2].1);
    assert_eq!(results[1].0, "call-2:result");
    assert_eq!(history[5].content, results[1].1);
}

fn decode(
    message: &ChatMessage,
    questions: Value,
) -> Vec<mainframe_types::display::AskUserQuestionAnswer> {
    let MessageContent::Node(mainframe_types::chat::MessageContentNode::ToolResult {
        content, ..
    }) = &message.content[0]
    else {
        panic!("a tool result");
    };
    let input = std::collections::HashMap::from([("questions".to_string(), questions)]);
    let envelope: Value = serde_json::from_str(content).unwrap();
    mainframe_display::decoders::MainframeDecoders
        .ask_user_question(content, Some(&input), Some(&envelope))
        .unwrap()
}

#[test]
fn the_kept_result_decodes_to_the_answers_and_leaves_the_skipped_question_out() {
    let dir = tempfile::tempdir().unwrap();
    ask_live(dir.path());
    let history = reload(dir.path());
    let answers = decode(&history[3], questions());
    assert_eq!(answers.len(), 1);
    assert_eq!(answers[0].question.as_str(), "Format?");
    let choices: Vec<_> = answers[0]
        .choices
        .as_ref()
        .unwrap()
        .iter()
        .map(|c| c.as_str())
        .collect();
    assert_eq!(choices, ["GIF"]);
    assert_eq!(answers[0].notes.as_deref(), Some("loop it"));
}

#[test]
fn a_kept_twin_answer_stays_with_its_own_question() {
    let dir = tempfile::tempdir().unwrap();
    ask_live(dir.path());
    let history = reload(dir.path());
    let answers = decode(&history[5], twins());
    assert_eq!(answers.len(), 1);
    assert_eq!(answers[0].question_id.as_deref(), Some("test_env"));
    let labels: Vec<_> = answers[0].answer.iter().map(|c| c.as_str()).collect();
    assert_eq!(labels, ["Prod"]);
}
