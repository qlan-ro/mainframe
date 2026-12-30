#[tokio::test]
async fn a_tool_result_from_before_a_new_session_is_read_from_the_earlier_transcript() {
    let dir = tempfile::tempdir().unwrap();
    let transcript = |name: &str, tool: &str| {
        let path = dir.path().join(name);
        let row = json!({"message": {"content": [
            {"type": "tool_result", "tool_use_id": tool, "content": format!("result of {tool}")}
        ]}});
        std::fs::write(&path, row.to_string()).unwrap();
        path.to_string_lossy().into_owned()
    };
    let earlier = transcript("session-1.jsonl", "tool_1");
    let current = transcript("session-2.jsonl", "tool_2");
    let mut stub = StubAdapter::new("claude", false);
    Arc::get_mut(&mut stub).unwrap().tool_reader = Some(Arc::new(
        mainframe_adapter_claude::adapter::ClaudeAdapter::default(),
    ));
    let (client, id) = tool_client(stub).await;
    let chat_id = id.clone();
    let sessions = client.ctx.core.db.call(move |db| {
        let segments = &db.segments;
        segments.record_native_id(&chat_id, "session-1", Some(&earlier))?;
        segments.record_native_id(&chat_id, "session-2", Some(&current))
    });
    sessions.await.unwrap();

    let results = format!("GET /api/chats/{id}/tool-result");
    for tool in ["tool_1", "tool_2"] {
        let result = client.data(&format!("{results}/{tool}"), "").await;
        assert_eq!(result["content"], format!("result of {tool}"));
    }
    let unknown = format!("{results}/tool_3 | | Tool result not available");
    client.assert_refused(404, &unknown).await;
}
