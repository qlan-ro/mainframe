//! What a handoff says about file changes and the task list.

use mainframe_types::chat::{TodoItem, TodoStatus};

use super::*;

fn block(messages: &[ChatMessage], saved_todos: Option<&[TodoItem]>) -> String {
    build_handoff(
        &identity(HandoffStrategy::Full, false),
        &[covered("Claude", messages)],
        saved_todos,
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
        let block = block(&messages, None);
        let item = format!("[file_change · turn 1 · Claude]\nNot applied {expected}\n</");
        assert!(block.contains(&item), "{name}: {block}");
    }
}

#[test]
fn the_saved_task_list_replaces_an_older_todo_write() {
    let messages = [
        user("plan it"),
        tool(
            "t",
            "TodoWrite",
            json!({"todos": [{"content": "old", "status": "pending"}]}),
        ),
        assistant("on it"),
    ];
    let todo = |content: &str, status| TodoItem {
        content: content.into(),
        status,
        active_form: content.into(),
        priority: None,
    };
    let saved = [
        todo("a", TodoStatus::Completed),
        todo("b", TodoStatus::InProgress),
        todo("c", TodoStatus::Pending),
    ];
    for (name, saved, expected) in [
        (
            "saved",
            &saved[..],
            "on it\n\n[todos · turn 1 · Claude]\n- [x] a\n- [~] b\n- [ ] c\n</",
        ),
        (
            "emptied",
            &saved[..0],
            "plan it\n\n[assistant · turn 1 · Claude]\non it\n</",
        ),
    ] {
        let block = block(&messages, Some(saved));
        assert!(block.contains(expected), "{name}: {block}");
        assert!(!block.contains("old"), "{name}: {block}");
    }
}
