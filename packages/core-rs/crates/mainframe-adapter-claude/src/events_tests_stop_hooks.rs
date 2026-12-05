use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;
use serde_json::json;

#[test]
fn stop_hook_status_waits_for_response_without_releasing_input() {
    let session = session();
    let sink = RecordingSink::default();
    let event = |subtype, outcome| {
        json!({"type": "system", "subtype": subtype, "hook_event": "Stop",
            "hook_id": "hook-1", "hook_name": "Stop", "outcome": outcome,
            "stderr": "private hook output"})
    };
    feed(
        &session,
        &sink,
        json!({"type":"system","subtype":"session_state_changed","state":"running"}),
    );
    feed(&session, &sink, event("hook_started", ""));
    assert_eq!(
        sink.r().stop_hook_status,
        [Some("Running Stop hook Stop…".into())]
    );
    assert_eq!(session.input_quiescence(), InputQuiescence::Busy);
    feed(&session, &sink, event("hook_response", "error"));
    assert_eq!(sink.r().stop_hook_status.last(), Some(&None));
    assert_eq!(sink.r().cli_messages, ["Stop hook Stop failed."]);
    assert_eq!(session.input_quiescence(), InputQuiescence::Busy);
    feed(
        &session,
        &sink,
        json!({"type":"system","subtype":"session_state_changed","state":"idle"}),
    );
    assert_eq!(session.input_quiescence(), InputQuiescence::Quiet);
}

#[test]
fn stop_hook_exit_two_clears_status_without_a_failure_notice() {
    let session = session();
    let sink = RecordingSink::default();
    feed(
        &session,
        &sink,
        json!({"type":"system","subtype":"session_state_changed","state":"running"}),
    );
    start_stop_hook(&session, &sink, "block", "Run tests");
    feed(
        &session,
        &sink,
        json!({"type":"system","subtype":"hook_response","hook_event":"Stop",
            "hook_id":"block","outcome":"error","exit_code":2}),
    );
    assert_eq!(
        sink.r().stop_hook_status,
        [Some("Running Stop hook Run tests…".into()), None]
    );
    assert!(sink.r().cli_messages.is_empty());
    assert_eq!(session.input_quiescence(), InputQuiescence::Busy);
}

#[test]
fn stop_hook_without_response_clears_on_idle() {
    let session = session();
    let sink = RecordingSink::default();
    start_stop_hook(&session, &sink, "interrupted", "Interrupted");
    feed(
        &session,
        &sink,
        json!({"type":"system","subtype":"session_state_changed","state":"idle"}),
    );
    assert_eq!(
        sink.r().stop_hook_status,
        [Some("Running Stop hook Interrupted…".into()), None]
    );
}

#[test]
fn stop_hook_from_exited_process_does_not_reappear() {
    let session = session();
    let sink = RecordingSink::default();
    start_stop_hook(&session, &sink, "old", "Old");
    session.process_exited(&sink);

    let next_sink = RecordingSink::default();
    start_stop_hook(&session, &next_sink, "new", "New");
    feed(
        &session,
        &next_sink,
        json!({"type":"system","subtype":"hook_response","hook_event":"Stop",
            "hook_id":"new","outcome":"success","exit_code":0}),
    );
    assert_eq!(
        next_sink.r().stop_hook_status,
        [Some("Running Stop hook New…".into()), None]
    );
}

fn start_stop_hook(session: &ClaudeSession, sink: &RecordingSink, id: &str, name: &str) {
    feed(
        session,
        sink,
        json!({"type":"system","subtype":"hook_started","hook_event":"Stop",
            "hook_id":id,"hook_name":name}),
    );
}
