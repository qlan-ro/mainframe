//! A chat composed from two Claude sessions (a context reset) keeps a tail
//! across restarts, pinned to both transcripts and its segment layout.
use super::*;

/// The fixture's chat, reset onto a second session of 30 messages `n0..n29`
/// after its first turn: two segments, each on its own transcript.
async fn composed() -> (Fixture, PathBuf) {
    let fixture = fixture().await;
    let second = fixture.directory.path().join("second.jsonl");
    let contents: String = (0..30)
        .map(|i| {
            let record = json!({"type":"user","uuid":format!("n{i}"),
                "sessionId":"second","timestamp":"2026-10-02T00:00:00Z",
                "message":{"role":"user","content":format!("later {i}")}});
            format!("{record}\n")
        })
        .collect();
    tokio::fs::write(&second, contents).await.unwrap();
    let (chat_id, file) = (
        fixture.chat_id.clone(),
        second.to_string_lossy().into_owned(),
    );
    fixture
        .ctx
        .core
        .db
        .call(move |db| {
            db.segments.add_result(&chat_id, &Default::default())?;
            db.segments
                .record_native_id(&chat_id, "second", Some(&file))?;
            db.chats.update(
                &chat_id,
                &mainframe_types::chat_patch::ChatPatch {
                    vendor_session_id: Some("second".into()),
                    session_file_path: Some(file),
                    ..Default::default()
                },
            )?;
            assert_eq!(db.segments.layout(&chat_id)?.segments.len(), 2);
            Ok(())
        })
        .await
        .unwrap();
    (fixture, second)
}

#[tokio::test]
async fn a_composed_chat_restarts_from_a_tail_equal_to_its_full_read() {
    let (fixture, _) = composed().await;
    let (_, original) = persist(&fixture).await;
    let original = serde_json::to_value(original.updates).unwrap();

    let ctx = restart(&fixture);
    let manager = &ctx.chat.chat_manager;
    let hub = &ctx.chat.facade_hub;
    assert!(hub.initial_history_ready(manager, &fixture.chat_id).await);
    let (_, cached) = hub
        .persisted_resume(manager, &request(&fixture.chat_id), options(), None)
        .await
        .unwrap();
    let cached = serde_json::to_value(cached.updates).unwrap();
    assert_eq!(cached, original);
    let window = cached.to_string();
    assert!(
        window.contains("later 29") && window.contains("message 99"),
        "{window}"
    );

    let messages = manager.get_messages(&fixture.chat_id).await;
    let order: Vec<&str> = messages.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(order.len(), 131);
    assert_eq!(
        (order[0], order[99], order[101], order[130]),
        ("m0", "m99", "n0", "n29")
    );
    let snapshot = ManagerPorts::new(Some(manager.clone()))
        .resume_snapshot(&fixture.chat_id)
        .await;
    let page = mainframe_acp::history_page::prepare(
        &snapshot.messages,
        &mainframe_types::acp::extensions::HistoryPageParams {
            session_id: fixture.chat_id.clone(),
            before: "message:0:top:n0".into(),
            containers: Some(3),
            items: None,
            turns: None,
            until_item_id: None,
        },
        Default::default(),
    );
    let page = serde_json::to_string(&page.containers).unwrap();
    assert!(
        page.contains("message 98") && page.contains("message 99"),
        "{page}"
    );
    assert!(!page.contains("later"), "{page}");
    ctx.chat.chat_manager.dispose();
    fixture.ctx.chat.chat_manager.dispose();
}

#[tokio::test]
async fn a_change_to_either_transcript_retires_the_composed_tail() {
    for older in [true, false] {
        let (fixture, second) = composed().await;
        persist(&fixture).await;
        let source = if older { &fixture.source } else { &second };
        let mut text = tokio::fs::read_to_string(source).await.unwrap();
        text.push('\n');
        tokio::fs::write(source, text).await.unwrap();

        let ctx = restart(&fixture);
        let ready = ctx
            .chat
            .facade_hub
            .initial_history_ready(&ctx.chat.chat_manager, &fixture.chat_id)
            .await;
        assert!(!ready, "older transcript changed: {older}");
        ctx.chat.chat_manager.dispose();
        fixture.ctx.chat.chat_manager.dispose();
    }
}
