use super::*;

#[test]
fn initial_transcript_path_is_the_project_jsonl_of_a_sanitized_session_id() {
    let projects = dirs::home_dir().unwrap().join(".claude/projects/-proj");
    for (id, file) in [
        ("session-id", "session-id.jsonl"),
        ("../../etc/passwd", "------etc-passwd.jsonl"),
    ] {
        let path = ClaudeAdapter::default().initial_transcript_path(id, "/proj");
        assert_eq!(path, projects.join(file).to_str().map(str::to_string));
    }
}

#[test]
fn get_tool_categories_matches_the_catalog() {
    let categories = ClaudeAdapter::default().get_tool_categories().unwrap();
    for (group, tool) in [
        (&categories.explore, "Read"),
        (&categories.hidden, "TodoWrite"),
        (&categories.hidden, "AskUserQuestion"),
        (&categories.progress, "TaskCreate"),
        (&categories.subagent, "Task"),
        (&categories.subagent, "Agent"),
    ] {
        assert!(group.contains(tool), "{tool}");
    }
}

#[test]
fn the_adapter_keeps_its_sessions_and_handles_plan_mode() {
    let adapter = ClaudeAdapter::default();
    let session = adapter.create_session(SessionOptions {
        codex_home: None,
        project_path: "/tmp".to_string(),
        chat_id: Some("chat-1".to_string()),
        mainframe_chat_id: "mf".to_string(),
        session_file_path: None,
        fork_source: None,
    });
    let sessions = adapter.sessions.lock().unwrap();
    assert_eq!(sessions.keys().collect::<Vec<_>>(), [session.id()]);
    assert!(adapter.create_plan_mode_handler().is_some());
}
