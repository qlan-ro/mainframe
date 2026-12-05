use super::*;
use mainframe_types::transcript_presentation::{
    PresentationState, PresentationUpdate, TranscriptPresentation,
};
#[derive(Default)]
struct RecordingSink {
    messages: Mutex<Vec<TranscriptPresentation>>,
    updates: Mutex<Vec<PresentationUpdate>>,
    events: Mutex<Vec<String>>,
}
impl SessionSink for RecordingSink {
    mainframe_adapter_api::forward_session_sink!(
        on_init,
        on_message,
        on_tool_result,
        on_permission,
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

    fn on_exit(&self, _code: Option<i32>) {
        self.events.lock().unwrap().push("exit".into());
    }
    fn on_message_with_presentation(
        &self,
        _content: Vec<mainframe_types::chat::MessageContent>,
        _meta: Option<mainframe_types::adapter::MessageMetadata>,
        context: TranscriptPresentation,
    ) {
        self.messages.lock().unwrap().push(context);
    }
    fn on_presentation_update(&self, update: PresentationUpdate) {
        self.events
            .lock()
            .unwrap()
            .push(format!("{:?}", update.presentation.state));
        self.updates.lock().unwrap().push(update);
    }
}

fn setup() -> (CodexSession, Arc<RecordingSink>, JsonRpcHandlers) {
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
    let sink = Arc::new(RecordingSink::default());
    *session.sink.lock().unwrap() = sink.clone();
    let handlers = session.build_handlers(Arc::new(ApprovalHandler::new(sink.clone())));
    (handlers.on_notification)("thread/started".into(), json!({"thread":{"id":"parent"}}));
    (session, sink, handlers)
}
fn start(handlers: &JsonRpcHandlers, turn: &str) {
    (handlers.on_notification)(
        "turn/started".into(),
        json!({"threadId":"parent","turn":{"id":turn}}),
    );
    final_item(handlers, turn);
}
fn final_item(handlers: &JsonRpcHandlers, turn: &str) {
    (handlers.on_notification)(
        "item/completed".into(),
        json!({"threadId":"parent","turnId":turn,"item":{"id":format!("answer-{turn}"),"type":"agentMessage","phase":"final_answer","text":"answer"}}),
    );
}
fn complete(handlers: &JsonRpcHandlers, turn: &str) {
    (handlers.on_notification)(
        "turn/completed".into(),
        json!({"threadId":"parent","turn":{"id":turn,"status":"completed"}}),
    );
}
fn assert_invalidated(sink: &RecordingSink) {
    let updates = sink.updates.lock().unwrap();
    assert!(
        updates
            .iter()
            .any(|u| u.presentation.turn_id == "[\"parent\",\"pending\"]"
                && u.presentation.state == PresentationState::Invalid)
    );
    assert!(
        updates
            .iter()
            .filter(|u| u.presentation.turn_id == "[\"parent\",\"closed\"]")
            .all(|u| u.presentation.state == PresentationState::Completed)
    );
}
#[tokio::test]
async fn kill_invalidates_delivered_final_from_unfinished_turn() {
    let (session, sink, handlers) = setup();
    start(&handlers, "closed");
    complete(&handlers, "closed");
    start(&handlers, "pending");
    assert!(sink.messages.lock().unwrap().last().unwrap().final_eligible);
    session.kill().await.unwrap();
    assert_invalidated(&sink);
}
#[test]
fn process_exit_invalidates_before_exit_and_stale_final_cannot_revive() {
    let (_session, sink, handlers) = setup();
    start(&handlers, "closed");
    complete(&handlers, "closed");
    start(&handlers, "pending");
    (handlers.on_exit)(Some(1));
    assert_invalidated(&sink);
    let events = sink.events.lock().unwrap().clone();
    assert_eq!(&events[events.len() - 2..], &["Invalid", "exit"]);
    let count = sink.messages.lock().unwrap().len();
    final_item(&handlers, "pending");
    complete(&handlers, "pending");
    assert_eq!(sink.messages.lock().unwrap().len(), count);
    let updates = sink.updates.lock().unwrap();
    assert!(
        updates
            .iter()
            .filter(|u| u.presentation.turn_id == "[\"parent\",\"pending\"]")
            .all(|u| u.presentation.state == PresentationState::Invalid)
    );
}

#[tokio::test]
async fn disposing_an_already_completed_turn_does_not_revoke_success() {
    for kill in [true, false] {
        let (session, sink, handlers) = setup();
        start(&handlers, "closed");
        complete(&handlers, "closed");
        let updates = sink.updates.lock().unwrap().len();
        if kill {
            session.kill().await.unwrap();
        } else {
            (handlers.on_exit)(Some(0));
        }
        assert_eq!(sink.updates.lock().unwrap().len(), updates);
        assert_eq!(sink.messages.lock().unwrap().len(), 1);
    }
}

#[path = "stop_tests.rs"]
mod stop_tests;

#[test]
fn interrupted_command_and_streaming_answer_close_with_cancelled_presentation() {
    for command in [false, true] {
        let (_session, sink, handlers) = setup();
        (handlers.on_notification)(
            "turn/started".into(),
            json!({"threadId":"parent","turn":{"id":"pending"}}),
        );
        let item = if command {
            let item = json!({"type":"commandExecution","id":"command","command":"sleep 60","status":"inProgress"});
            (handlers.on_notification)(
                "item/started".into(),
                json!({"threadId":"parent","turnId":"pending","item":item}),
            );
            item
        } else {
            (handlers.on_notification)(
                "item/agentMessage/delta".into(),
                json!({"threadId":"parent","turnId":"pending","itemId":"partial","delta":"Partial answer"}),
            );
            json!({"type":"agentMessage","id":"partial","text":"Partial answer"})
        };
        (handlers.on_notification)(
            "item/completed".into(),
            json!({"threadId":"parent","turnId":"pending","item":item}),
        );
        (handlers.on_notification)(
            "turn/completed".into(),
            json!({"threadId":"parent","turn":{"id":"pending","status":"interrupted","items":[item]}}),
        );
        let updates = sink.updates.lock().unwrap();
        assert_eq!(
            updates.last().unwrap().presentation.state,
            PresentationState::Cancelled
        );
        assert!(updates.iter().all(|u| !u.presentation.final_eligible));
        assert_eq!(sink.messages.lock().unwrap().len(), 1);
    }
}
