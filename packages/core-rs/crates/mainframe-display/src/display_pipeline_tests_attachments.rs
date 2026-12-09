#[test]
fn renders_an_attachment_only_user_turn_with_empty_content() {
    let mut c = 0;
    let messages = vec![raw_msg(
        &mut c,
        "user",
        vec![],
        json!({ "metadata": { "attachments": [{ "name": "notes.txt", "kind": "file" }] } }),
    )];
    let result = prepare_messages_for_client(&messages, None);
    assert_eq!(result.len(), 1);
    assert_eq!(result[0].r#type, DisplayMessageType::User);
    assert!(result[0].content.is_empty());
    assert_eq!(
        result[0].metadata.as_ref().unwrap()["attachments"],
        json!([{ "name": "notes.txt", "kind": "file" }])
    );
}

#[test]
fn suppresses_empty_content_with_unrelated_metadata_and_no_attachment_evidence() {
    let mut c = 0;
    let messages = vec![raw_msg(
        &mut c,
        "user",
        vec![txt("<command-name>do-thing</command-name>")],
        json!({ "metadata": { "foo": 1 } }),
    )];
    let result = prepare_messages_for_client(&messages, None);
    assert_eq!(result.len(), 0);
}

#[test]
fn groups_consecutive_explore_tools_into_a_tool_group() {
    let mut c = 0;
    let messages = vec![
        raw_msg(
            &mut c,
            "assistant",
            vec![
                tu("tu1", "Read", json!({ "file": "/a.ts" })),
                tu("tu2", "Grep", json!({ "pattern": "foo" })),
                tu("tu3", "Glob", json!({ "pattern": "*.ts" })),
            ],
            json!({}),
        ),
        raw_msg(
            &mut c,
            "tool_result",
            vec![
                tr("tu1", "a-content", false),
                tr("tu2", "grep-result", false),
                tr("tu3", "glob-result", false),
            ],
            json!({}),
        ),
    ];
    let cats = test_categories();
    let result = prepare_messages_for_client(&messages, Some(&cats));
    let groups = content_json(&result[0])
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["type"] == "tool_group")
        .count();
    assert_eq!(groups, 1);
}

#[test]
fn preserves_thinking_block_position_among_grouped_tool_calls() {
    let mut c = 0;
    let messages = vec![
        raw_msg(
            &mut c,
            "assistant",
            vec![
                txt("Let me think"),
                json!({ "type": "thinking", "thinking": "reasoning here" }),
                tu("tu1", "Read", json!({ "file_path": "a.ts" })),
                tu("tu2", "Read", json!({ "file_path": "b.ts" })),
                tu("tu3", "Bash", json!({ "command": "ls" })),
            ],
            json!({}),
        ),
        raw_msg(
            &mut c,
            "tool_result",
            vec![
                tr("tu1", "content-a", false),
                tr("tu2", "content-b", false),
                tr("tu3", "ls-output", false),
            ],
            json!({}),
        ),
    ];
    let cats = test_categories();
    let result = prepare_messages_for_client(&messages, Some(&cats));
    let content = content_json(&result[0]);
    let types: Vec<String> = content
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["type"].as_str().unwrap().to_string())
        .collect();
    let thinking_idx = types.iter().position(|t| t == "thinking").unwrap();
    let text_idx = types.iter().position(|t| t == "text").unwrap();
    assert!(thinking_idx > text_idx);
    assert_ne!(thinking_idx, 0);
}

#[test]
fn cold_replay_preserves_same_name_attachment_ids() {
    let mut c = 0;
    let messages = vec![raw_msg(
        &mut c,
        "user",
        vec![txt(concat!(
            "<attached_file_path name=\"paste.txt\" path=\"/attachments/chat/files/aaaaaaaaaaaaaaaaaaaaa-paste.txt\" media_type=\"application/vnd.mainframe.pasted-text\" size_bytes=601 />\n",
            "<attached_file_path name=\"paste.txt\" path=\"/attachments/chat/files/bbbbbbbbbbbbbbbbbbbbb-paste.txt\" media_type=\"application/vnd.mainframe.pasted-text\" size_bytes=602 />",
        ))],
        json!({}),
    )];
    let result = prepare_messages_for_client(&messages, None);
    assert_eq!(
        result[0].metadata.as_ref().unwrap()["attachedFiles"],
        json!([
            { "id": "aaaaaaaaaaaaaaaaaaaaa", "kind": "file", "name": "paste.txt", "mediaType": "application/vnd.mainframe.pasted-text", "sizeBytes": 601 },
            { "id": "bbbbbbbbbbbbbbbbbbbbb", "kind": "file", "name": "paste.txt", "mediaType": "application/vnd.mainframe.pasted-text", "sizeBytes": 602 },
        ]),
    );
}
