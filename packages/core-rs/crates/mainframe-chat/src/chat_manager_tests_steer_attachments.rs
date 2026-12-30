#[tokio::test]
async fn steer_with_attachment_ids_delivers_image_and_file_prefix() {
    let deps = FakeDeps::arc();
    *deps.workspace.attachments.lock().unwrap() = Some(ProcessedAttachments {
        images: vec![ImageInput {
            media_type: "image/png".to_string(),
            data: "AAA".to_string(),
            path: None,
        }],
        message_content: vec![MessageContent::Leaf(LeafContent::Text {
            text: "[Image: shot.png]".to_string(),
            parent_tool_use_id: None,
        })],
        text_prefix: vec!["prefix".to_string()],
        attachment_previews: vec![serde_json::json!({ "id": "att-1" })],
    });
    let mgr = ChatManager::new(deps.clone());
    let session = RecSession::new("c1", true, true);
    seed_active(
        &mgr,
        "c1",
        working_chat("c1", Some("t"), true),
        session.clone(),
    );

    let ids = vec!["att-1".to_string()];
    let message = NewMessage::default();
    let unjoined = mgr.join_turn("c1", "hello", Some(&ids), message);
    assert!(unjoined.await.unwrap().is_none());

    assert_eq!(*session.images_calls.lock().unwrap(), [1]);
    assert_eq!(*session.steer_calls.lock().unwrap(), ["prefix\n\nhello"]);
    assert!(session.send_message_calls.lock().unwrap().is_empty());
    let queued = mgr.get_queued_for_chat("c1");
    assert_eq!(queued[0].attachment_ids.as_deref(), Some(ids.as_slice()));
    assert_eq!(queued[0].steered, Some(true));
}

#[tokio::test]
async fn queued_acknowledgement_removes_only_the_matching_chat_row() {
    let deps = FakeDeps::arc();
    let mgr = ChatManager::new(deps);
    let session = RecSession::new("c1", true, true);
    seed_active(&mgr, "c1", working_chat("c1", Some("t"), true), session);

    mgr.send_message("c1", "hi", None, None).await.unwrap();
    let row = mgr.get_queued_for_chat("c1").remove(0);
    let other = QueuedMessageRef {
        chat_id: "c2".into(),
        ..row.clone()
    };
    mgr.shared.queued_refs.lock().unwrap().insert(0, other);
    mgr.handle_queued_processed("c1", &row.uuid);
    assert!(mgr.get_queued_for_chat("c1").is_empty());
    assert_eq!(mgr.get_queued_for_chat("c2")[0].uuid, row.uuid);
}
