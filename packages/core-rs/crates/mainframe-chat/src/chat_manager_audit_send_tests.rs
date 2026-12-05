use super::*;

#[tokio::test]
async fn inline_queue_ack_removes_the_ref() {
    let manager = ChatManager::new(FakeDeps::arc());
    let session = RecSession::new("c1", true, true);
    *session.ack_sink.lock().unwrap() = Some(manager.event_handler.build_sink("c1", None));
    seed_active(
        &manager,
        "c1",
        working_chat("c1", Some("t"), true),
        session.clone(),
    );
    manager
        .send_message("c1", "queued", None, None)
        .await
        .unwrap();
    assert!(manager.get_queued_for_chat("c1").is_empty());
    drop(session.ack_sink.lock().unwrap().take());
}

async fn command_history_after_error(error: AdapterError) -> (SendError, Vec<ChatMessage>) {
    let manager = ChatManager::new(FakeDeps::arc());
    let session = RecSession::new("c1", false, true);
    *session.send_err.lock().unwrap() = Some(error);
    seed_active(
        &manager,
        "c1",
        working_chat("c1", Some("t"), false),
        session,
    );
    let response = manager
        .send_message(
            "c1",
            "/test",
            None,
            Some(CommandMeta {
                name: "test".into(),
                source: "mainframe".into(),
                args: Some("test".into()),
            }),
        )
        .await;
    (response.unwrap_err(), manager.get_messages("c1").await)
}

#[tokio::test]
async fn refused_command_is_removed_from_history() {
    let (error, history) =
        command_history_after_error(AdapterError::DeliveryRejected("refused".into())).await;
    assert!(error.never_delivered());
    assert!(history.is_empty());
}

#[tokio::test]
async fn unconfirmed_command_stays_in_history() {
    let (error, history) =
        command_history_after_error(AdapterError::Message("ack lost".into())).await;
    assert!(!error.never_delivered());
    assert_eq!(history.len(), 1);
    assert!(
        matches!(&history[0].content[..], [MessageContent::Leaf(LeafContent::Text { text, .. })] if text == "/test")
    );
}
