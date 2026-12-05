use super::*;
#[test]
fn user_event_entry_uuid_becomes_the_tool_result_vendor_id() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({
            "type": "user",
            "uuid": "entry-uuid-2",
            "message": { "role": "user", "content": [
                { "type": "tool_result", "tool_use_id": "tu_1", "content": "done" }
            ] }
        }),
    );
    assert_eq!(
        sink.r().last_tool_result_vendor_id,
        Some("entry-uuid-2".to_string())
    );
}

#[test]
fn skips_cli_message_when_replay() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({ "type": "user", "isReplay": true, "uuid": "some-uuid", "message": { "role": "user", "content": [ { "type": "text", "text": "Hello from user" } ] } }),
    );
    assert!(sink.r().cli_messages.is_empty());
    assert_eq!(sink.r().queued, vec!["some-uuid".to_string()]);
}

#[test]
fn surfaces_visible_in_transcript_only() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({ "type": "user", "isVisibleInTranscriptOnly": true, "message": { "role": "user", "content": "Unknown skill: /unknown" } }),
    );
    assert_eq!(
        sink.r().cli_messages,
        vec!["Unknown skill: /unknown".to_string()]
    );
}

#[test]
fn assistant_event_without_a_uuid_leaves_vendor_id_absent() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({
            "type": "assistant",
            "message": { "model": "claude", "content": [
                { "type": "text", "text": "hi" }
            ] }
        }),
    );
    assert_eq!(
        sink.r().last_message_metadata.as_ref().unwrap().vendor_id,
        None
    );
}

#[test]
fn skips_cli_message_when_meta_local_command() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({ "type": "user", "isMeta": true, "message": { "role": "user", "content": [ { "type": "text", "text": "<local-command-caveat>skill content</local-command-caveat>" } ] } }),
    );
    assert!(sink.r().cli_messages.is_empty());
}

#[test]
fn skips_when_content_begins_with_compaction_preamble() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({ "type": "user", "message": { "role": "user", "content": "This session is being continued from a previous conversation that ran out of context. Summary: ..." } }),
    );
    assert!(sink.r().cli_messages.is_empty());
}

#[test]
fn top_level_result_fires_on_result() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({ "type": "result", "subtype": "success", "total_cost_usd": 0.002, "usage": { "input_tokens": 200, "output_tokens": 80 } }),
    );
    assert_eq!(sink.r().results, 1);
}

#[test]
fn skips_string_content_flagged_is_compact_summary() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({ "type": "user", "isCompactSummary": true, "isVisibleInTranscriptOnly": true, "message": { "role": "user", "content": "This session is being continued from a previous conversation that ran out of context. Summary: ..." } }),
    );
    assert!(sink.r().cli_messages.is_empty());
}

#[test]
fn assistant_event_entry_uuid_becomes_the_message_metadata_vendor_id() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({
            "type": "assistant",
            "uuid": "entry-uuid-1",
            "message": { "model": "claude", "content": [
                { "type": "text", "text": "hi" }
            ] }
        }),
    );
    assert_eq!(
        sink.r().last_message_metadata.as_ref().unwrap().vendor_id,
        Some("entry-uuid-1".to_string())
    );
}

#[test]
fn surfaces_cli_text_when_not_replay_not_meta() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({ "type": "user", "message": { "role": "user", "content": [ { "type": "text", "text": "Unknown command: /inisights. Did you mean /insights?" } ] } }),
    );
    assert_eq!(
        sink.r().cli_messages,
        vec!["Unknown command: /inisights. Did you mean /insights?".to_string()]
    );
}

#[test]
fn rejection_abort_is_reported_as_interrupted() {
    let s = session();
    let sink = RecordingSink::default();
    let denial = serde_json::json!({
        "type": "user", "message": {"content": [{
            "type": "tool_result", "tool_use_id": "edit", "is_error": true,
            "content": "Please leave story.txt unchanged."
        }]}, "tool_result_meta": [{"id": "edit", "non_execution_kind": "user-rejected"}]
    });
    let interruption = serde_json::json!({
        "type": "user", "uuid": "stop",
        "message": {"content": "[Request interrupted by user for tool use]  " }
    });
    let mut result = serde_json::json!({
        "type": "result", "subtype": "error_during_execution", "is_error": true,
        "terminal_reason": "aborted_tools"
    });
    feed(&s, &sink, denial.clone());
    feed(&s, &sink, interruption);
    feed(&s, &sink, result.clone());
    assert_eq!(sink.r().result_subtype.as_deref(), Some("interrupted"));

    feed(&s, &sink, result.clone());
    assert_eq!(
        sink.r().result_subtype.as_deref(),
        Some("error_during_execution")
    );

    feed(&s, &sink, denial.clone());
    feed(
        &s,
        &sink,
        serde_json::json!({
            "type": "assistant", "message": {"content": [{"type": "text", "text": "Understood."}]}
        }),
    );
    feed(&s, &sink, result.clone());
    assert_eq!(
        sink.r().result_subtype.as_deref(),
        Some("error_during_execution")
    );

    feed(&s, &sink, denial);
    result["terminal_reason"] = serde_json::json!("api_error");
    feed(&s, &sink, result);
    assert_eq!(
        sink.r().result_subtype.as_deref(),
        Some("error_during_execution")
    );
}

#[test]
fn compact_stdout_echo_is_hidden_live() {
    let s = session();
    let sink = RecordingSink::default();
    let stdout = "<local-command-stdout>Compacted </local-command-stdout>";
    let prompt = format!("Explain {stdout} in the transcript.");
    for content in [
        serde_json::json!(stdout),
        serde_json::json!([{"type": "text", "text": stdout}]),
        serde_json::json!(prompt),
    ] {
        feed(
            &s,
            &sink,
            serde_json::json!({"type": "user", "message": {"role": "user", "content": content}}),
        );
    }
    assert_eq!(sink.r().cli_messages, vec![prompt]);
}

#[test]
fn a_synthetic_task_result_replay_still_resolves_its_queued_message() {
    let session = session();
    let sink = RecordingSink::default();
    feed(
        &session,
        &sink,
        serde_json::json!({
            "type": "user", "isReplay": true, "isSynthetic": true,
            "uuid": "mid-turn", "origin": {"kind": "unclassified"},
            "message": {"role": "user", "content": "<mainframe-task-result task=\"orchard\" chat=\"child\" status=\"completed\">Done.</mainframe-task-result>"}
        }),
    );
    assert_eq!(sink.r().queued, vec!["mid-turn"]);
    assert!(sink.r().cli_messages.is_empty());
}

#[test]
fn a_result_acknowledges_every_input_uuid_with_any_origin() {
    let session = session();
    let sink = RecordingSink::default();
    feed(
        &session,
        &sink,
        serde_json::json!({
            "type": "result", "subtype": "success",
            "origin": {"kind": "task-notification"},
            "user_message_uuid": "between-turn",
            "user_message_uuids": ["between-turn", "batched"]
        }),
    );
    assert_eq!(sink.r().queued, vec!["between-turn", "batched"]);
}
