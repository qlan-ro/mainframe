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
    let blocks = build_tool_result_blocks(&message, None);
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
    let blocks = build_tool_result_blocks(&message, Some(&sidecar));
    assert!(matches!(
        blocks.as_slice(),
        [MessageContent::Node(MessageContentNode::ToolResult { content, .. })]
            if serde_json::from_str::<Value>(content).unwrap() == sidecar
    ));
}
