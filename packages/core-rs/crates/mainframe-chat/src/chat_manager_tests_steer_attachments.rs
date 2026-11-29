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
    mgr.steer_with_attachments("c1", "hello", Some(&ids))
        .await
        .unwrap();

    assert_eq!(*session.images_calls.lock().unwrap(), [1]);
    assert_eq!(*session.steer_calls.lock().unwrap(), ["prefix\n\nhello"]);
    assert!(session.send_message_calls.lock().unwrap().is_empty());
    let queued = mgr.get_queued_for_chat("c1");
    assert_eq!(queued[0].attachment_ids.as_deref(), Some(ids.as_slice()));
    assert_eq!(queued[0].steered, Some(true));

    let row = queued[0].clone();
    mgr.event_handler
        .build_sink("c1", None)
        .on_queued_processed(&row.uuid);
    assert!(mgr.get_queued_for_chat("c1").is_empty());
    let messages = mgr.get_messages("c1").await;
    let sent = messages
        .iter()
        .find(|message| message.id == row.message_id)
        .unwrap();
    let metadata = sent.metadata.as_ref().unwrap();
    assert!(!metadata.contains_key("queued"));
    assert_eq!(metadata.get("steered"), Some(&serde_json::json!(true)));
}

#[tokio::test]
async fn rejected_attachment_steer_can_queue_once_with_its_uploads() {
    let mgr = ChatManager::new(FakeDeps::arc());
    let session = RecSession::new("c1", true, true);
    *session.steer_err.lock().unwrap() = Some(AdapterError::DeliveryRejected("turn ended".into()));
    seed_active(
        &mgr,
        "c1",
        working_chat("c1", Some("t"), true),
        session.clone(),
    );
    let ids = ["att-1".into()];

    let error = mgr
        .steer_with_attachments("c1", "hello", Some(&ids))
        .await
        .unwrap_err();
    assert!(error.never_delivered());
    assert!(mgr.get_queued_for_chat("c1").is_empty());
    let id = mgr
        .send_message_with_queue_id("c1", "hello", Some(&ids), None)
        .await
        .unwrap()
        .unwrap();
    let rows = mgr.get_queued_for_chat("c1");
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].message_id, id);
    assert_eq!(rows[0].attachment_ids.as_deref(), Some(ids.as_slice()));
    assert_eq!(rows[0].steered, None);
    assert_eq!(session.send_message_calls.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn unanswered_attachment_steer_waits_for_user_confirmation() {
    let mgr = steer_recovery_manager();
    let session = RecSession::new("c1", false, true);
    *session.steer_err.lock().unwrap() = Some(AdapterError::Message("reply timed out".into()));
    seed_active(
        &mgr,
        "c1",
        working_chat("c1", Some("t"), true),
        session.clone(),
    );
    let ids = ["att-1".into()];

    mgr.steer_with_attachments("c1", "hello", Some(&ids))
        .await
        .unwrap();
    let rows = mgr.get_queued_for_chat("c1");
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].delivery.as_deref(), Some("unconfirmed"));
    assert_eq!(rows[0].attachment_ids.as_deref(), Some(ids.as_slice()));
    assert_eq!(rows[0].steered, None);
    assert!(session.send_message_calls.lock().unwrap().is_empty());
    mgr.confirm_uncertain_input("c1", &rows[0].message_id)
        .await
        .unwrap();
    assert!(mgr.get_queued_for_chat("c1").is_empty());
    let messages = mgr.get_messages("c1").await;
    let sent = messages
        .iter()
        .find(|message| message.id == rows[0].message_id)
        .unwrap();
    assert!(!sent.metadata.as_ref().unwrap().contains_key("queued"));
    assert!(session.send_message_calls.lock().unwrap().is_empty());
}

fn steer_recovery_manager() -> ChatManager {
    let deps = FakeDeps::arc();
    let db = mainframe_db::actor::SqliteActor::spawn(|| {
        let db = mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"))?;
        db.connection().execute("INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p1','p','/p','','')", [])?;
        db.connection().execute("INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at) VALUES ('c1','p1','codex','active','','')", [])?;
        Ok(db)
    }).unwrap();
    assert!(deps.store.idle_db.set(db).is_ok());
    ChatManager::new(deps)
}

#[tokio::test]
async fn claude_exit_retains_steers_without_a_replay_ack() {
    let mgr = steer_recovery_manager();
    let session = RecSession::new("c1", true, true);
    seed_active(&mgr, "c1", working_chat("c1", Some("t"), true), session);
    let ids = ["att-1".into()];
    mgr.steer_with_attachments("c1", "with file", Some(&ids))
        .await
        .unwrap();
    mgr.steer_message("c1", "text-only").await.unwrap();

    mgr.event_handler.build_sink("c1", None).on_exit(Some(1));

    let rows = mgr.get_queued_for_chat("c1");
    assert_eq!(rows.len(), 2);
    assert!(
        rows.iter()
            .all(|row| row.delivery.as_deref() == Some("unconfirmed") && row.steered.is_none())
    );
    assert_eq!(rows[0].attachment_ids.as_deref(), Some(ids.as_slice()));
}

#[tokio::test]
async fn steer_uuid_cannot_be_reused_or_acknowledged_by_another_chat() {
    let mgr = ChatManager::new(FakeDeps::arc());
    for chat in ["c1", "c2"] {
        seed_active(
            &mgr,
            chat,
            working_chat(chat, Some("t"), true),
            RecSession::new(chat, true, true),
        );
    }
    let id = "deadbeef-0000-4000-8000-000000000001";
    mgr.steer_with_message_id("c1", "first", None, Some(id))
        .await
        .unwrap();
    mgr.event_handler
        .build_sink("c2", None)
        .on_queued_processed(id);
    assert_eq!(mgr.get_queued_for_chat("c1").len(), 1);
    assert!(matches!(
        mgr.steer_with_message_id("c2", "second", None, Some(id))
            .await,
        Err(SendError::SteerIdInUse)
    ));
    assert!(mgr.get_queued_for_chat("c2").is_empty());
}

#[tokio::test]
async fn claude_exit_retries_an_uncertain_steer_after_a_failed_persist() {
    let mgr = steer_recovery_manager();
    let session = RecSession::new("c1", true, true);
    seed_active(&mgr, "c1", working_chat("c1", Some("t"), true), session);
    let ids = ["att-1".into()];
    mgr.steer_with_attachments("c1", "with file", Some(&ids))
        .await
        .unwrap();

    crate::test_support::FAIL_QUEUE_PUT.set(true);
    mgr.event_handler.build_sink("c1", None).on_exit(Some(1));
    crate::test_support::FAIL_QUEUE_PUT.set(false);

    assert!(mgr.shared.deps.idle_queue_list("c1").unwrap().is_empty());
    let rows = mgr.get_queued_for_chat("c1");
    assert_eq!(rows[0].delivery.as_deref(), Some("unconfirmed"));
    assert_eq!(rows[0].attachment_ids.as_deref(), Some(ids.as_slice()));
    assert_eq!(mgr.shared.volatile_steers.lock().unwrap()["c1"].len(), 1);

    mgr.enqueue_maintenance_input("c1", "next", None, None)
        .await
        .unwrap();
    let stored = mgr.shared.deps.idle_queue_list("c1").unwrap();
    assert_eq!(stored.len(), 2);
    assert_eq!(
        stored[0].delivery,
        mainframe_db::idle_compaction_queue::DeliveryState::Unconfirmed
    );
    assert_eq!(stored[0].attachment_ids.as_deref(), Some(ids.as_slice()));
    assert!(mgr.shared.volatile_steers.lock().unwrap().is_empty());
}
