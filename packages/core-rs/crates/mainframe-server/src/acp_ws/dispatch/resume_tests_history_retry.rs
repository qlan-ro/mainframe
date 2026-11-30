use super::*;

#[tokio::test(start_paused = true)]
async fn failed_resume_then_retry_replays_and_caches_history() {
    use std::sync::atomic::Ordering;
    let fixture = fixture(Paging::Declines).await;
    fixture.history.fail.store(true, Ordering::SeqCst);

    let (_id, connection, mut rx) = fixture.ctx.chat.facade_hub.register("codex".into());
    connection.mark_windowed_history_opted_in();
    let request = |id| {
        let mut request = resume_request(id, &fixture.chat_id);
        request.params.as_mut().unwrap()["_meta"] =
            json!({ "_mainframe.dev": { "window": { "turns": 10 } } });
        if id == 2 {
            request.params.as_mut().unwrap()["_meta"]["_mainframe.dev"]["historyRetry"] =
                json!(true);
        }
        let ports = Arc::new(ManagerPorts::new(Some(Arc::clone(
            &fixture.ctx.chat.chat_manager,
        ))));
        start_resume(request, &fixture.ctx, &connection, ports);
    };

    request(1);
    let failure = next_frame(&mut rx).await;
    assert_eq!(failure["error"]["code"], -32603);
    assert_eq!(
        failure["error"]["message"],
        "internal error: fixture history failure"
    );
    let failed: Vec<_> = std::iter::from_fn(|| rx.try_recv().ok())
        .filter_map(|frame| serde_json::from_str::<serde_json::Value>(&frame).ok())
        .collect();
    assert!(
        !failed
            .iter()
            .any(|frame| frame["method"] == "_mainframe.dev/replay_complete")
    );

    fixture.history.fail.store(false, Ordering::SeqCst);
    request(2);
    let replay = next_frame(&mut rx).await;
    assert_eq!(replay["id"], 2);
    assert!(replay.get("result").is_some());
    let retried = drain(&mut rx).await;
    assert!(
        std::iter::once(&replay)
            .chain(&retried)
            .any(|frame| frame.to_string().contains("message 59"))
    );
    assert!(
        retried
            .iter()
            .any(|frame| frame["method"] == "_mainframe.dev/replay_complete")
    );
    assert!(tail_stored(&fixture).await);
    assert_eq!(fixture.history.loads(), 2);

    assert!(replied(&open(&fixture).await));
    assert_eq!(fixture.history.loads(), 2);
    fixture.ctx.chat.chat_manager.dispose();
}
