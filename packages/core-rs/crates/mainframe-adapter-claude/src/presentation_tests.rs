#[path = "presentation_tests_lifecycle.rs"]
mod lifecycle;
#[path = "presentation_tests_notifications.rs"]
mod notifications;
#[path = "presentation_tests_support.rs"]
mod support;
use mainframe_types::transcript_presentation::PresentationPhase;
use serde_json::{Value, json};
use support::*;
#[test]
fn exact_final_blocks_require_successful_parent_result() {
    let session = session();
    let sink = RecordingSink::default();
    feed(
        &session,
        &sink,
        assistant("work", "entry-work", Value::Null),
    );
    feed(
        &session,
        &sink,
        assistant("final", "entry-final-1", Value::Null),
    );
    feed(
        &session,
        &sink,
        assistant("final", "entry-final-2", json!("end_turn")),
    );
    assert!(sink.updates.lock().unwrap().is_empty());
    feed(&session, &sink, result());
    let messages = sink.messages.lock().unwrap();
    assert_eq!(
        messages
            .iter()
            .map(|(_, id, _)| id.as_str())
            .collect::<Vec<_>>(),
        ["work", "final", "entry-final-2"]
    );
    assert!(
        messages
            .iter()
            .all(|(_, _, context)| !context.final_eligible)
    );
    assert_final_update(&sink);
}

#[test]
fn retained_partial_id_closes_final_after_tool_result_continuation() {
    let session = session();
    let sink = RecordingSink::default();
    feed(
        &session,
        &sink,
        assistant("work", "work-entry", Value::Null),
    );
    feed(
        &session,
        &sink,
        json!({"type":"user","session_id":"provider-session","message":{"content":[{"type":"tool_result","tool_use_id":"tool","content":"done"}]}}),
    );
    feed(
        &session,
        &sink,
        json!({"type":"stream_event","session_id":"provider-session","event":{"type":"message_start","message":{"id":"final"}}}),
    );
    feed(
        &session,
        &sink,
        assistant("final", "final-entry", Value::Null),
    );
    feed(
        &session,
        &sink,
        json!({"type":"stream_event","session_id":"provider-session","event":{"type":"message_delta","delta":{"stop_reason":"end_turn"}}}),
    );
    feed(&session, &sink, result());
    let updates = sink.updates.lock().unwrap();
    assert_eq!(
        updates
            .iter()
            .find(|u| u.presentation.final_eligible)
            .unwrap()
            .source_message_ids
            .as_ref()
            .unwrap(),
        &["final"]
    );
}

#[test]
fn steering_replay_retry_and_conflicting_sessions_cannot_be_repaired_by_success() {
    for ambiguity in [
        json!({"type":"user","message":{"content":"steering"}}),
        json!({"type":"user","isReplay":true,"uuid":"queued","message":{"content":"queued"}}),
        json!({"type":"system","subtype":"api_error","retry_attempt":1}),
        json!({"type":"assistant","session_id":"other","message":{"id":"foreign","content":[{"type":"text","text":"foreign"}]}}),
    ] {
        let session = session();
        let sink = RecordingSink::default();
        feed(
            &session,
            &sink,
            assistant("work", "work-entry", Value::Null),
        );
        feed(&session, &sink, ambiguity);
        feed(
            &session,
            &sink,
            assistant("final", "final-entry", json!("end_turn")),
        );
        feed(&session, &sink, result());
        let updates = sink.updates.lock().unwrap();
        assert!(updates.iter().any(|u| u.presentation.state
            == mainframe_types::transcript_presentation::PresentationState::Invalid));
        assert!(updates.iter().all(|u| !u.presentation.final_eligible));
    }
}

#[test]
fn conflicting_late_stop_reason_never_recovers_eligibility() {
    let session = session();
    let sink = RecordingSink::default();
    feed(
        &session,
        &sink,
        assistant("final", "entry-1", json!("end_turn")),
    );
    feed(
        &session,
        &sink,
        assistant("final", "entry-2", json!("tool_use")),
    );
    feed(&session, &sink, result());
    assert!(
        sink.updates
            .lock()
            .unwrap()
            .iter()
            .all(|u| !u.presentation.final_eligible)
    );
}

fn assert_final_update(sink: &RecordingSink) {
    let updates = sink.updates.lock().unwrap();
    let final_update = updates
        .iter()
        .find(|u| u.presentation.final_eligible)
        .unwrap();
    assert_eq!(
        final_update.source_message_ids.as_ref().unwrap(),
        &["final", "entry-final-2"]
    );
    assert_eq!(
        final_update.presentation.phase,
        Some(PresentationPhase::FinalAnswer)
    );
    assert_eq!(
        final_update
            .presentation
            .timing
            .as_ref()
            .unwrap()
            .duration_ms,
        Some(123)
    );
}

#[test]
fn explicit_live_task_prompt_labels_each_message_across_compaction() {
    let session = session();
    let sink = RecordingSink::default();
    feed(&session, &sink, assistant("first", "a1", json!("end_turn")));
    feed(&session, &sink, result());
    feed(
        &session,
        &sink,
        json!({
            "type": "user",
            "session_id": "provider-session",
            "origin": {"kind":"task-notification"},
            "promptId": "task-prompt",
            "message": {"content": "<task-notification><status>completed</status><summary>Tests finished</summary></task-notification>"}
        }),
    );
    let mut empty = assistant("second", "a-empty", Value::Null);
    empty["message"]["content"] = json!([]);
    feed(&session, &sink, empty);
    feed(
        &session,
        &sink,
        assistant("second", "a2", json!("tool_use")),
    );
    feed(
        &session,
        &sink,
        json!({"type":"system","subtype":"compact_boundary"}),
    );
    feed(
        &session,
        &sink,
        assistant("continued", "a4", json!("end_turn")),
    );
    feed(&session, &sink, result());
    feed(&session, &sink, assistant("third", "a3", json!("end_turn")));
    let group = Some(r#"["provider-session","task-prompt"]"#.to_string());
    assert_eq!(
        *sink.prompt_groups.lock().unwrap(),
        vec![None, group.clone(), group.clone(), group, None]
    );
    let messages = sink.messages.lock().unwrap();
    assert_ne!(messages[0].2.turn_id, messages[1].2.turn_id);
    assert_eq!(
        *sink.prompt_events.lock().unwrap(),
        vec![
            None,
            Some("Tests finished".into()),
            Some("Tests finished".into()),
            Some("Tests finished".into()),
            None
        ]
    );
}

#[test]
fn a_live_notifications_reply_names_the_call_whose_work_ended() {
    use mainframe_types::adapter::HiddenPromptTask;
    let session = session();
    let sink = RecordingSink::default();
    feed(&session, &sink, assistant("first", "a1", json!("end_turn")));
    feed(&session, &sink, result());
    feed(
        &session,
        &sink,
        json!({
            "type": "user",
            "session_id": "provider-session",
            "origin": {"kind":"task-notification"},
            "promptId": "task-prompt",
            "message": {"content": "<task-notification><tool-use-id>toolu_bg</tool-use-id><status>failed</status><summary>Build failed</summary></task-notification>"}
        }),
    );
    feed(
        &session,
        &sink,
        assistant("second", "a2", json!("end_turn")),
    );
    feed(&session, &sink, result());
    let ended = HiddenPromptTask {
        tool_use_id: "toolu_bg".into(),
        status: "failed".into(),
    };
    assert_eq!(*sink.prompt_tasks.lock().unwrap(), vec![None, Some(ended)]);
}
