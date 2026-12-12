//! Event order recorded from Claude Code 2.1.346: `/compact` written while a
//! turn runs is reported `queued`, the turn finishes, then the command is
//! reported `started` and compacts.
use crate::events::tests::RecordingSink;
use crate::session::ClaudeSession;
use crate::session::tests::{session, spawned_with_stdin};
use mainframe_adapter_api::idle_compaction::*;
use serde_json::{Value, json};

const COMMAND: &str = "00000000-0000-4000-8000-000000000001";

fn emit(session: &ClaudeSession, sink: &RecordingSink, event: Value) {
    crate::events::handle_stdout(session, format!("{event}\n").as_bytes(), sink);
}

fn lifecycle(state: &str) -> Value {
    json!({"type": "command_lifecycle", "command_uuid": COMMAND, "state": state, "uuid": format!("lc-{state}")})
}

fn turn(text: &str) -> Vec<Value> {
    vec![
        json!({"type": "system", "subtype": "init", "session_id": "sess-1"}),
        json!({"type": "assistant", "message": {"id": "msg-1", "role": "assistant", "content": [{"type": "text", "text": text}]}}),
        json!({"type": "result", "subtype": "success", "is_error": false}),
    ]
}

fn compaction() -> Vec<Value> {
    vec![
        json!({"type": "system", "subtype": "init", "session_id": "sess-1"}),
        json!({"type": "system", "subtype": "compact_boundary", "uuid": "boundary", "compact_metadata": {"pre_tokens": 22000, "post_tokens": 2000}}),
        json!({"type": "user", "uuid": "summary", "message": {"content": "This session is being continued"}}),
        json!({"type": "user", "uuid": COMMAND, "isReplay": true, "message": {"content": "<command-name>/compact</command-name>"}}),
        json!({"type": "result", "subtype": "success", "is_error": false}),
    ]
}

fn request(session: &ClaudeSession) -> NativeCompactionRequest {
    NativeCompactionRequest {
        id: "idle-compact:chat:run".into(),
        session_generation: session.id.clone(),
        origin: CompactionOrigin::Idle,
        command_uuid: COMMAND.into(),
    }
}

fn texts(sink: &RecordingSink) -> Vec<String> {
    let messages = sink.all("on_message");
    let text = |m: &Value| m["content"][0]["text"].as_str().map(str::to_owned);
    messages.iter().filter_map(text).collect()
}

/// `reports_lifecycle`: whether this CLI emitted lifecycles before the
/// compaction, as current CLIs do for every prompt sent with a uuid.
#[tokio::test]
async fn a_turn_running_when_compact_is_written_keeps_its_events() {
    for reports_lifecycle in [true, false] {
        let session = session();
        let mut stdin = spawned_with_stdin(&session);
        let sink = RecordingSink::default();
        if reports_lifecycle {
            let prompt =
                json!({"type": "command_lifecycle", "command_uuid": "p", "state": "completed"});
            emit(&session, &sink, prompt);
        }
        let future = session.compact_idle(request(&session));
        tokio::pin!(future);
        tokio::select! {
            result = &mut future => panic!("premature result {result:?}"),
            _ = stdin.recv() => {}
        }
        let mut events = if reports_lifecycle {
            vec![lifecycle("queued")]
        } else {
            Vec::new()
        };
        events.extend(turn("background task finished"));
        events.extend(reports_lifecycle.then(|| lifecycle("started")));
        events.extend(compaction());
        events.extend(reports_lifecycle.then(|| lifecycle("completed")));
        for event in events {
            emit(&session, &sink, event);
        }
        let metadata = tokio::time::timeout(std::time::Duration::from_secs(1), future).await;
        let case = format!("reports_lifecycle: {reports_lifecycle}");
        if reports_lifecycle {
            assert_eq!(texts(&sink), ["background task finished"], "{case}");
            assert_eq!(sink.all("on_result").len(), 1, "{case}");
            let metadata = metadata.unwrap().unwrap();
            assert_eq!(metadata.after_tokens, Some(2000), "{case}");
        } else {
            // Without lifecycles the turn is taken for the compaction, as before.
            assert!(texts(&sink).is_empty(), "{case}");
            assert!(metadata.unwrap().is_err(), "{case}");
        }
        assert!(session.maintenance.ready(), "{case}");
    }
}

#[tokio::test]
async fn an_idle_compaction_stays_silent_and_leaves_activity_alone() {
    let session = session();
    let mut stdin = spawned_with_stdin(&session);
    let sink = RecordingSink::default();
    emit(
        &session,
        &sink,
        json!({"type": "command_lifecycle", "command_uuid": "p", "state": "completed"}),
    );
    let before = session.last_activity_at();
    let future = session.compact_idle(request(&session));
    tokio::pin!(future);
    tokio::select! {
        result = &mut future => panic!("premature result {result:?}"),
        _ = stdin.recv() => {}
    }
    let mut events = vec![lifecycle("queued"), lifecycle("started")];
    events.extend(compaction());
    events.push(lifecycle("completed"));
    for event in events {
        emit(&session, &sink, event);
    }
    assert!(future.await.is_ok());
    assert!(texts(&sink).is_empty());
    assert!(sink.all("on_result").is_empty());
    assert_eq!(session.last_activity_at(), before);
}
