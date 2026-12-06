use crate::history_converters::convert_history_entry;
use mainframe_types::chat::{MessageContent, MessageContentNode};
use serde_json::json;

#[test]
fn snake_case_sidecar_marks_history_tool_result_interrupted() {
    let entry = json!({
        "type": "user",
        "uuid": "result",
        "tool_use_result": {"stdout": "partial", "interrupted": true},
        "message": {"content": [{
            "type": "tool_result", "tool_use_id": "bash", "content": "partial"
        }]}
    });
    let row = convert_history_entry(&entry, "chat", &mut Default::default()).unwrap();
    assert!(matches!(
        row.content.as_slice(),
        [MessageContent::Node(MessageContentNode::ToolResult {
            interrupted: true,
            ..
        })]
    ));
}
