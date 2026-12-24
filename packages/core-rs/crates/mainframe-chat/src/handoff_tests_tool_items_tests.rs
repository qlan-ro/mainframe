//! What a handoff says about file changes and the task list.

use super::*;

fn block(messages: &[ChatMessage]) -> String {
    build_handoff(
        &identity(HandoffStrategy::Full, false),
        &[covered("Claude", messages)],
        &HashSet::new(),
        64_000,
    )
    .unwrap()
    .block
}

#[test]
fn a_refused_or_failed_file_change_is_not_handed_over_as_made() {
    let file = json!({"file_path": "/a.rs"});
    let notebook = json!({"notebook_path": "/a.ipynb"});
    for (name, input, denied, expected) in [
        ("Edit", &file, true, "(refused): edit /a.rs"),
        ("Edit", &file, false, "(failed): edit /a.rs"),
        ("MultiEdit", &file, false, "(failed): edit /a.rs"),
        ("NotebookEdit", &notebook, true, "(refused): edit /a.ipynb"),
        ("Write", &file, true, "(refused): write /a.rs"),
        ("Write", &file, false, "(failed): write /a.rs"),
    ] {
        let messages = [
            user("change it"),
            tool("t", name, input.clone()),
            msg(
                ChatMessageType::ToolResult,
                json!([{"type": "tool_result", "toolUseId": "t", "content": "no",
                        "isError": true, "denied": denied}]),
            ),
        ];
        let block = block(&messages);
        let item = format!("[file_change · turn 1 · Claude]\nNot applied {expected}\n</");
        assert!(block.contains(&item), "{name}: {block}");
    }
}
