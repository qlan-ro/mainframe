use super::*;
use mainframe_types::display::{DisplayContent, DisplayNode};

pub(super) async fn create_task(mgr: &ChatManager, sink: &dyn SessionSink) {
    mgr.send_message("c1", "Track the screenshot review", None, None)
        .await
        .unwrap();
    task_item(
        sink,
        "create",
        "TaskCreate",
        json!({"subject": "Check screenshots"}),
        "Task #1 created successfully: Check screenshots",
    );
    sink.on_result(ok_result());
}

pub(super) fn task_item(sink: &dyn SessionSink, id: &str, name: &str, input: Value, result: &str) {
    sink.on_message(
        blocks(json!([{ "type": "tool_use", "id": id, "name": name, "input": input }])),
        None,
    );
    sink.on_tool_result(
        blocks(json!([{ "type": "tool_result", "toolUseId": id, "content": result, "isError": false }])),
        None,
    );
}

pub(super) fn update_subject(display: &[DisplayMessage]) -> Option<&str> {
    display
        .iter()
        .flat_map(|message| &message.content)
        .find_map(|content| {
            let DisplayContent::Node(DisplayNode::TaskProgress { items }) = content else {
                return None;
            };
            items
                .iter()
                .find(|item| item.name == "TaskUpdate")?
                .input
                .get("subject")?
                .as_str()
        })
}
