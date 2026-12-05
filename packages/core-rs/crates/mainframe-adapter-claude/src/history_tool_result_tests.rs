use super::*;
use serde_json::json;

#[test]
fn extract_string_content() {
    assert_eq!(extract_tool_result_content(Some(&json!("hello"))), "hello");
}

#[test]
fn extract_flattens_text_blocks() {
    let c = json!([{ "type": "text", "text": "A" }, { "type": "text", "text": "B" }]);
    assert_eq!(extract_tool_result_content(Some(&c)), "A\nB");
}

/// `mcp__mainframe__html_render` (todo #437) replays as the bare reference
/// object; the client's `parseHtmlPreviewRef` reads exactly this text.
#[test]
fn extract_keeps_an_html_render_reference_verbatim() {
    let reference = r#"{"previewId":"hp_0123","title":"Chart","bytes":42}"#;
    let c = json!([{ "type": "text", "text": reference }]);
    assert_eq!(extract_tool_result_content(Some(&c)), reference);
}

#[test]
fn extract_null_becomes_empty_json_string() {
    assert_eq!(extract_tool_result_content(None), "\"\"");
    assert_eq!(extract_tool_result_content(Some(&Value::Null)), "\"\"");
}

#[test]
fn derive_modified_from_create_content() {
    let tur = json!({ "type": "create", "content": "new file body" });
    assert_eq!(
        derive_modified_file(Some(&tur), None).as_deref(),
        Some("new file body")
    );
}

#[test]
fn derive_modified_from_edit_first_occurrence() {
    let tur = json!({ "oldString": "a", "newString": "b" });
    assert_eq!(
        derive_modified_file(Some(&tur), Some("a a")).as_deref(),
        Some("b a")
    );
}

#[test]
fn derive_modified_replace_all() {
    let tur = json!({ "oldString": "a", "newString": "b", "replaceAll": true });
    assert_eq!(
        derive_modified_file(Some(&tur), Some("a a")).as_deref(),
        Some("b b")
    );
}

#[test]
fn build_blocks_filters_to_tool_results() {
    let message = json!({
        "content": [
            { "type": "text", "text": "ignore" },
            { "type": "tool_result", "tool_use_id": "tu_1", "content": "OK", "is_error": false }
        ]
    });
    let blocks = build_tool_result_blocks(&Value::Null, &message, None);
    assert_eq!(blocks.len(), 1);
    match &blocks[0] {
        MessageContent::Node(MessageContentNode::ToolResult {
            tool_use_id,
            content,
            is_error,
            ..
        }) => {
            assert_eq!(tool_use_id, "tu_1");
            assert_eq!(content, "OK");
            assert!(!is_error);
        }
        _ => panic!("expected tool_result"),
    }
}

#[test]
fn retains_structured_question_answers_from_claude_sidecar() {
    let message = json!({"content": [{
        "type": "tool_result",
        "tool_use_id": "question-1",
        "content": "The user answered: \"Color?\"=\"Blue, with a matte finish\"."
    }]});
    let sidecar = json!({"answers": {"Color?": ["Blue, with a matte finish"]}});
    let blocks = build_tool_result_blocks(&Value::Null, &message, Some(&sidecar));
    assert!(matches!(
        blocks.as_slice(),
        [MessageContent::Node(MessageContentNode::ToolResult { content, .. })]
            if serde_json::from_str::<Value>(content).unwrap() == sidecar
    ));
}

#[test]
fn live_interruption_metadata_applies_only_to_the_named_result() {
    let event = json!({
        "message": { "content": [
            {"type": "tool_result", "tool_use_id": "stopped", "is_error": true, "content": "Aborted"},
            {"type": "tool_result", "tool_use_id": "failed", "is_error": true, "content": "Exit code 1"}
        ]},
        "tool_result_meta": [{"id": "stopped", "non_execution_kind": "interrupted"}]
    });
    let results = build_tool_result_blocks(&event, &event["message"], None);
    assert!(matches!(
        results.as_slice(),
        [
            MessageContent::Node(MessageContentNode::ToolResult {
                interrupted: true,
                denied: false,
                ..
            }),
            MessageContent::Node(MessageContentNode::ToolResult {
                interrupted: false,
                ..
            }),
        ]
    ));
}

fn denied_flags(record: &Value) -> Vec<(String, bool, bool)> {
    let message = &record["message"];
    build_tool_result_blocks(record, message, None)
        .into_iter()
        .map(|block| match block {
            MessageContent::Node(MessageContentNode::ToolResult {
                tool_use_id,
                is_error,
                denied,
                ..
            }) => (tool_use_id, is_error, denied),
            other => panic!("expected tool_result, got {other:?}"),
        })
        .collect()
}

/// The CLI's live `user` event for a rejected edit, as stream-json sends it (#563).
#[test]
fn a_rejected_call_in_the_live_stream_is_denied_not_failed() {
    let event = json!({
        "type": "user",
        "message": { "role": "user", "content": [
            { "type": "tool_result", "tool_use_id": "toolu_edit", "is_error": true,
              "content": "User denied permission" }
        ]},
        "tool_result_meta": [{ "id": "toolu_edit", "non_execution_kind": "user-rejected" }],
    });
    assert_eq!(
        denied_flags(&event),
        vec![("toolu_edit".into(), true, true)]
    );
}

/// The same rejection as the saved transcript records it, and a plain failure beside it.
#[test]
fn a_rejected_call_in_history_is_denied_and_a_failure_is_not() {
    let entry = json!({
        "type": "user",
        "toolDenialKind": "permission-rule",
        "message": { "role": "user", "content": [
            { "type": "tool_result", "tool_use_id": "toolu_bash", "is_error": true,
              "content": "Permission to use Bash has been denied." }
        ]},
    });
    assert_eq!(
        denied_flags(&entry),
        vec![("toolu_bash".into(), true, true)]
    );
    let failure = json!({
        "type": "user",
        "message": { "role": "user", "content": [
            { "type": "tool_result", "tool_use_id": "toolu_make", "is_error": true,
              "content": "Exit code 2" }
        ]},
    });
    assert_eq!(
        denied_flags(&failure),
        vec![("toolu_make".into(), true, false)]
    );
}

#[test]
fn successful_synthetic_question_keeps_its_origin_without_answers() {
    let record = json!({
        "isSynthetic": true,
        "message": {"content": [{
            "type": "tool_result", "tool_use_id": "fictional_synthetic_question",
            "is_error": false, "content": "The user answered: \"Format?\"=\"GIF\"."
        }]}
    });
    let sidecar = json!({"answers": {"Format?": "GIF"}});
    let blocks = build_tool_result_blocks(&record, &record["message"], Some(&sidecar));
    assert!(matches!(
        blocks.as_slice(),
        [MessageContent::Node(MessageContentNode::ToolResult { content, is_error: false, .. })]
            if serde_json::from_str::<Value>(content).unwrap() == json!({"questionReplyOrigin": "synthetic"})
    ));
}

#[test]
fn legacy_saved_answer_does_not_establish_origin() {
    let reply = question_result(
        "The user answered: \"Format?\"=\"GIF\".".into(),
        Some(&json!({"answers": {"Format?": "GIF"}})),
        false,
        || Some(json!({"Format?": {"options": ["GIF"]}})),
    );
    assert_eq!(
        serde_json::from_str::<Value>(&reply).unwrap(),
        json!({"questionReplyOrigin": "unverified"})
    );
}

#[test]
fn stopped_bash_with_partial_output_uses_structured_result() {
    for key in ["toolUseResult", "tool_use_result"] {
        let mut record = json!({
            "message": {"content": [{
                "type": "tool_result", "tool_use_id": "bash", "is_error": true,
                "content": "ready\n<error>Command was aborted before completion</error>"
            }]}
        });
        record[key] = json!({"stdout": "ready", "stderr": "", "interrupted": true});
        for multiple_results in [false, true] {
            let blocks = build_tool_result_blocks(&record, &record["message"], record.get(key));
            assert_eq!(blocks.len(), if multiple_results { 2 } else { 1 });
            for block in blocks {
                assert!(matches!(
                    block,
                    MessageContent::Node(MessageContentNode::ToolResult { interrupted, .. })
                        if interrupted != multiple_results
                ));
            }
            record["message"]["content"].as_array_mut().unwrap().push(json!({
                "type": "tool_result", "tool_use_id": "other", "is_error": true, "content": "Exit code 1"
            }));
        }
    }
}
