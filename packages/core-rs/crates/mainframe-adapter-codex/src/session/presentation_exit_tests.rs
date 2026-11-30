use std::future::Future as _;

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

#[cfg(unix)]
async fn fake_app_server(script: &str) -> (CodexSession, Arc<RecordingSink>, Arc<JsonRpcClient>) {
    use std::process::Stdio;

    let (session, sink, handlers) = setup();
    start(&handlers, "pending");
    let child = tokio::process::Command::new("/bin/sh")
        .process_group(0)
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .args(["-c", script])
        .spawn()
        .unwrap();
    let client = Arc::new(JsonRpcClient::new(child, handlers));
    *session.client.lock().unwrap() = Some(client.clone());
    (session, sink, client)
}

#[cfg(unix)]
#[tokio::test]
async fn unacknowledged_interrupt_closes_the_process_and_clears_the_turn() {
    let (session, sink, client) = fake_app_server("read request; sleep 60").await;
    session.interrupt_inner().await.unwrap();
    tokio::time::timeout(Duration::from_millis(100), client.closed())
        .await
        .unwrap();
    assert!(!session.is_spawned());
    assert!(session.state.lock().unwrap().current_turn_id.is_none());
    assert!(
        sink.events
            .lock()
            .unwrap()
            .iter()
            .any(|event| event == "exit")
    );
}

#[cfg(unix)]
#[tokio::test]
async fn completed_turn_survives_a_hung_interrupt_rpc() {
    assert_completed_turn_keeps_process("").await;
}

#[cfg(unix)]
#[tokio::test]
async fn completed_turn_survives_a_rejected_interrupt_rpc() {
    assert_completed_turn_keeps_process(
        r#"printf '%s\n' '{"id":1,"error":{"code":-32602,"message":"no active turn to interrupt"}}'; sleep 0.1;"#,
    )
    .await;
}

#[cfg(unix)]
async fn assert_completed_turn_keeps_process(response: &str) {
    let script = format!(
        r#"read request; {response}
        printf '%s\n' '{{"method":"turn/completed","params":{{"threadId":"parent","turn":{{"id":"pending","status":"completed","items":[]}}}}}}'
        sleep 60"#
    );
    let (session, _sink, client) = fake_app_server(&script).await;
    let result = tokio::time::timeout(Duration::from_secs(2), session.interrupt_inner())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(result, mainframe_types::adapter::InterruptOutcome::Stopped);
    assert!(!client.is_closing());
    session.kill().await.unwrap();
}

#[cfg(unix)]
#[tokio::test]
async fn stop_closes_a_server_hung_creating_the_thread() {
    let (session, _sink, client) = fake_app_server("read request; sleep 60").await;
    {
        let mut state = session.state.lock().unwrap();
        state.current_turn_id = None;
        state.thread_id = None;
    }
    let mut send = std::pin::pin!(session.send_message_inner("hello".into(), Vec::new(), None));
    std::future::poll_fn(|cx| {
        assert!(send.as_mut().poll(cx).is_pending());
        std::task::Poll::Ready(())
    })
    .await;
    assert!(session.silent_for(mainframe_types::time::now_ms(), 0));
    let (sent, stop) = tokio::join!(send, session.interrupt_inner());
    assert!(sent.is_err());
    assert_eq!(
        stop.unwrap(),
        mainframe_types::adapter::InterruptOutcome::ForceStopped
    );
    assert!(client.is_closing());
}

#[cfg(unix)]
#[tokio::test]
async fn spontaneous_process_exit_clears_the_active_turn() {
    let (session, sink, client) = fake_app_server("exit 23").await;
    tokio::time::timeout(Duration::from_secs(3), client.closed())
        .await
        .unwrap();
    assert!(session.state.lock().unwrap().current_turn_id.is_none());
    assert!(
        sink.events
            .lock()
            .unwrap()
            .iter()
            .any(|event| event == "exit")
    );
}

#[test]
fn stall_health_exempts_a_silent_command_until_completion() {
    let (session, _sink, handlers) = setup();
    start(&handlers, "pending");
    let now = mainframe_types::time::now_ms();
    assert!(!session.silent_for(now, 600_000));
    assert!(session.silent_for(now + 600_001, 600_000));
    for (method, status, expected) in [
        ("item/started", "inProgress", false),
        ("item/completed", "completed", true),
    ] {
        (handlers.on_notification)(
            method.into(),
            json!({"threadId":"parent","turnId":"pending","item":{
                "id":"command","type":"commandExecution","command":"sleep 1200",
                "cwd":"/tmp","status":status,"commandActions":[]
            }}),
        );
        assert_eq!(session.silent_for(now + 610_000, 600_000), expected);
    }
}
