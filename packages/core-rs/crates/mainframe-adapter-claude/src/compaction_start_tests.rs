//! Event order recorded from Claude Code 2.1.346: `/compact` written while a
//! turn runs is reported `queued`, the turn finishes, then the command is
//! reported `started` and compacts. A plain interrupt leaves a queued command
//! queued; a command the CLI drops gets only its terminal state.
use crate::events::tests::RecordingSink;
use crate::session::ClaudeSession;
use crate::session::tests::{session, spawned_with_stdin};
use mainframe_adapter_api::adapter::AdapterSession as _;
use mainframe_adapter_api::idle_compaction::*;
use serde_json::{Value, json};
use std::time::Duration;
use tokio::sync::mpsc::Receiver;

const COMMAND: &str = "00000000-0000-4000-8000-000000000001";

fn emit(session: &ClaudeSession, sink: &RecordingSink, event: Value) {
    crate::events::handle_stdout(session, format!("{event}\n").as_bytes(), sink);
}

fn emit_all(session: &ClaudeSession, sink: &RecordingSink, events: Vec<Value>) {
    for event in events {
        emit(session, sink, event);
    }
}

fn lifecycle(state: &str) -> Value {
    json!({"type": "command_lifecycle", "command_uuid": COMMAND, "state": state, "uuid": format!("lc-{state}")})
}

fn partial(id: &str, text: &str) -> Vec<Value> {
    let wrap =
        |inner: Value| json!({"type": "stream_event", "event": inner, "parent_tool_use_id": null});
    vec![
        wrap(
            json!({"type": "message_start", "message": {"id": id, "role": "assistant", "content": []}}),
        ),
        wrap(
            json!({"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}),
        ),
        wrap(
            json!({"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": text}}),
        ),
    ]
}

fn turn_start(text: &str) -> Vec<Value> {
    let mut events = vec![json!({"type": "system", "subtype": "init", "session_id": "sess-1"})];
    events.extend(partial("msg-turn", text));
    events.push(json!({"type": "assistant", "message": {"id": "msg-turn", "role": "assistant", "content": [{"type": "text", "text": text}]}}));
    events
}

fn success() -> Value {
    json!({"type": "result", "subtype": "success", "is_error": false})
}

fn compaction() -> Vec<Value> {
    let mut events = vec![
        json!({"type": "system", "subtype": "init", "session_id": "sess-1"}),
        json!({"type": "system", "subtype": "compact_boundary", "uuid": "boundary", "compact_metadata": {"pre_tokens": 22000, "post_tokens": 2000}}),
        json!({"type": "user", "uuid": "summary", "message": {"content": "This session is being continued"}}),
        json!({"type": "user", "uuid": COMMAND, "isReplay": true, "message": {"content": "<command-name>/compact</command-name>"}}),
    ];
    events.extend(partial("msg-compact", "compaction output"));
    events.push(json!({"type": "assistant", "message": {"id": "msg-compact", "role": "assistant", "content": [{"type": "text", "text": "compaction output"}]}}));
    events.push(success());
    events
}

fn request(session: &ClaudeSession) -> NativeCompactionRequest {
    NativeCompactionRequest {
        id: "idle-compact:chat:run".into(),
        session_generation: session.id.clone(),
        origin: CompactionOrigin::Idle,
        command_uuid: COMMAND.into(),
    }
}

fn texts(sink: &RecordingSink, callback: &str) -> Vec<String> {
    let text = |m: &Value| m["content"][0]["text"].as_str().map(str::to_owned);
    sink.all(callback).iter().filter_map(text).collect()
}

/// A session whose CLI reported a prompt's lifecycle, as current CLIs do.
fn reporting_session() -> (
    std::sync::Arc<ClaudeSession>,
    Receiver<Vec<u8>>,
    RecordingSink,
) {
    let session = session();
    let stdin = spawned_with_stdin(&session);
    session.state.lock().unwrap().partial.emit_interval_ms = 0;
    let sink = RecordingSink::default();
    let prompt = json!({"type": "command_lifecycle", "command_uuid": "p", "state": "completed"});
    emit(&session, &sink, prompt);
    (session, stdin, sink)
}

async fn written(stdin: &mut Receiver<Vec<u8>>) {
    let payload = tokio::time::timeout(Duration::from_secs(1), stdin.recv()).await;
    assert!(payload.unwrap().is_some(), "/compact was not written");
}

#[tokio::test]
async fn a_turn_queued_ahead_of_compact_reaches_the_chat() {
    let error_only =
        json!({"type": "result", "subtype": "error_during_execution", "is_error": true});
    for (case, turn, result) in [
        (
            "streamed turn",
            turn_start("background task finished"),
            success(),
        ),
        ("error-only result", Vec::new(), error_only),
    ] {
        let (session, mut stdin, sink) = reporting_session();
        let future = session.compact_idle(request(&session));
        tokio::pin!(future);
        tokio::select! {
            result = &mut future => panic!("premature result {result:?}"),
            () = written(&mut stdin) => {}
        }
        emit(&session, &sink, lifecycle("queued"));
        emit_all(&session, &sink, turn.clone());
        emit(&session, &sink, result);
        let streamed = if turn.is_empty() {
            vec![]
        } else {
            vec!["background task finished"]
        };
        assert_eq!(texts(&sink, "on_message"), streamed, "{case}");
        assert_eq!(texts(&sink, "on_message_partial"), streamed, "{case}");
        assert_eq!(sink.all("on_result").len(), 1, "{case}");
        emit(&session, &sink, lifecycle("started"));
        emit_all(&session, &sink, compaction());
        emit(&session, &sink, lifecycle("completed"));
        let metadata = future.await.unwrap();
        assert_eq!(metadata.after_tokens, Some(2000), "{case}");
        assert_eq!(
            texts(&sink, "on_message"),
            streamed,
            "{case}: compaction leaked"
        );
        assert_eq!(
            texts(&sink, "on_message_partial"),
            streamed,
            "{case}: compaction leaked"
        );
        assert_eq!(sink.all("on_result").len(), 1, "{case}");
        assert!(session.ready_for_input(), "{case}");
    }
}

#[tokio::test]
async fn a_cli_without_lifecycles_is_not_compacted() {
    let session = session();
    let mut stdin = spawned_with_stdin(&session);
    let sink = RecordingSink::default();
    assert!(!session.supports_native_compaction());
    assert!(session.compact_idle(request(&session)).await.is_err());
    assert!(stdin.try_recv().is_err(), "/compact was written");
    emit_all(&session, &sink, turn_start("a real turn"));
    assert_eq!(texts(&sink, "on_message"), ["a real turn"]);
    assert!(session.ready_for_input());
}

/// Stop, or the completion timeout, while `/compact` waits behind a turn: the
/// CLI still runs it later, and its events must stay out of the chat.
#[tokio::test(start_paused = true)]
async fn a_compaction_given_up_before_it_starts_still_owns_its_late_run() {
    for interrupt in [false, true] {
        let case = if interrupt { "interrupt" } else { "timeout" };
        let (session, mut stdin, sink) = reporting_session();
        let future = session.compact_idle(request(&session));
        tokio::pin!(future);
        tokio::select! {
            result = &mut future => panic!("premature result {result:?}"),
            () = written(&mut stdin) => {}
        }
        emit(&session, &sink, lifecycle("queued"));
        emit_all(&session, &sink, turn_start("still running"));
        if interrupt {
            session.interrupt().await.unwrap();
        }
        assert!(future.await.is_err(), "{case}");
        emit(&session, &sink, success());
        assert_eq!(sink.all("on_result").len(), 1, "{case}: the turn's result");
        assert!(
            !session.ready_for_input(),
            "{case}: the CLI still holds /compact"
        );
        emit(&session, &sink, lifecycle("started"));
        emit_all(&session, &sink, compaction());
        emit(&session, &sink, lifecycle("completed"));
        assert_eq!(texts(&sink, "on_message"), ["still running"], "{case}");
        assert_eq!(
            texts(&sink, "on_message_partial"),
            ["still running"],
            "{case}"
        );
        assert_eq!(sink.all("on_result").len(), 1, "{case}");
        assert!(sink.all("on_compact").is_empty(), "{case}");
        assert!(session.ready_for_input(), "{case}");
    }
}

#[tokio::test]
async fn a_queued_compaction_the_cli_drops_gives_input_back() {
    let idle = json!({"type": "system", "subtype": "session_state_changed", "state": "idle"});
    for (case, dropped) in [
        ("cancelled", lifecycle("cancelled")),
        ("idle", idle.clone()),
    ] {
        let (session, mut stdin, sink) = reporting_session();
        let future = session.compact_idle(request(&session));
        tokio::pin!(future);
        tokio::select! {
            result = &mut future => panic!("premature result {result:?}"),
            () = written(&mut stdin) => {}
        }
        // An `idle` the CLI sent before reading `/compact` says nothing about it.
        emit(&session, &sink, idle.clone());
        assert!(!session.ready_for_input(), "{case}");
        emit(&session, &sink, lifecycle("queued"));
        emit(&session, &sink, dropped);
        assert!(future.await.is_err(), "{case}");
        assert!(session.ready_for_input(), "{case}");
        emit_all(&session, &sink, turn_start("next turn"));
        assert_eq!(texts(&sink, "on_message"), ["next turn"], "{case}");
    }
}

#[tokio::test]
async fn an_idle_compaction_stays_silent_and_leaves_activity_alone() {
    let (session, mut stdin, sink) = reporting_session();
    let before = session.last_activity_at();
    let future = session.compact_idle(request(&session));
    tokio::pin!(future);
    tokio::select! {
        result = &mut future => panic!("premature result {result:?}"),
        () = written(&mut stdin) => {}
    }
    let mut events = vec![lifecycle("queued"), lifecycle("started")];
    events.extend(compaction());
    events.push(lifecycle("completed"));
    emit_all(&session, &sink, events);
    assert!(future.await.is_ok());
    assert!(texts(&sink, "on_message").is_empty());
    assert!(texts(&sink, "on_message_partial").is_empty());
    assert!(sink.all("on_result").is_empty());
    assert_eq!(session.last_activity_at(), before);
}
