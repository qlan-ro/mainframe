use super::*;

#[test]
fn child_frame_does_not_replace_parent_context_tokens() {
    let s = session();
    let sink = RecordingSink::default();
    for frame in [
        serde_json::json!({"type": "assistant", "message": {
            "content": [], "usage": {"input_tokens": 80000}
        }}),
        serde_json::json!({"type": "assistant", "parent_tool_use_id": "child", "message": {
            "content": [], "usage": {"input_tokens": 2000}
        }}),
        serde_json::json!({"type": "result", "subtype": "success"}),
    ] {
        feed(&s, &sink, frame);
    }
    assert_eq!(sink.r().context_tokens, Some(80000));
}
