use super::*;

fn sent_texts(session: &IdleTestSession) -> Vec<String> {
    let sent = session.sent.lock_recover();
    sent.iter().map(|s| s.0.clone()).collect()
}

/// `b` is queued during `a`'s turn; a Stop that held nothing must not hold it.
#[tokio::test]
async fn a_stop_with_nothing_queued_does_not_hold_prompts_queued_later() {
    for stop in [false, true] {
        let (manager, deps, session) = fixture(IdleTestSession::new()).await;
        assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
        manager
            .send_message("c", "first", None, None)
            .await
            .unwrap();
        if stop {
            manager.stop_chat("c").await.unwrap();
        }
        finish_turn(&session, false);
        manager.send_message("c", "a", None, None).await.unwrap();
        assert_eq!(sent_texts(&session), ["first", "a"], "stop: {stop}");
        let b = manager.send_message_with_queue_id("c", "b", None, None);
        assert!(
            b.await.unwrap().is_some(),
            "stop: {stop}: b waits for a's turn"
        );
        finish_turn(&session, false);
        manager.drain_maintenance_queue("c").await.unwrap();
        assert_eq!(sent_texts(&session), ["first", "a", "b"], "stop: {stop}");
        assert!(
            deps.idle_queue_pause("c").unwrap().is_none(),
            "stop: {stop}"
        );
    }
}

/// The stale pauses older builds stored: no rows, kept across a restart.
#[tokio::test]
async fn a_stored_pause_with_no_prompts_ends_at_the_next_send() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    deps.idle_queue_set_pause("c", Some("Stopped")).unwrap();
    manager.send_message("c", "a", None, None).await.unwrap();
    assert!(deps.idle_queue_pause("c").unwrap().is_none());
    assert!(!manager.shared.queue_input_paused("c", None));
    manager.send_message("c", "b", None, None).await.unwrap();
    finish_turn(&session, false);
    manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(sent_texts(&session), ["a", "b"]);
}

#[tokio::test]
async fn a_stop_holding_a_prompt_keeps_it_and_later_prompts_held() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .send_message("c", "first", None, None)
        .await
        .unwrap();
    manager.send_message("c", "held", None, None).await.unwrap();
    manager.stop_chat("c").await.unwrap();
    manager
        .send_message("c", "later", None, None)
        .await
        .unwrap();
    finish_turn(&session, false);
    manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(sent_texts(&session), ["first"]);
    let pause = deps.idle_queue_pause("c").unwrap().unwrap();
    assert_eq!(pause.reason, "Stopped");
    let queue = deps.idle_queue_list("c").unwrap();
    let held: Vec<_> = queue.iter().map(|input| input.content.as_str()).collect();
    assert_eq!(held, ["held", "later"]);
}
