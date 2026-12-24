use super::*;

fn end_hand_over(deps: &FakeDeps) {
    use mainframe_db::person_handoffs::release;
    let db = deps.store.idle_db.get().unwrap();
    db.call_blocking(|d| release(d.connection(), "c", Some("offer")))
        .unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chat_on_its_way_to_a_teammate_rests_until_the_offer_ends() {
    let (manager, deps, session) = fixture(claude()).await;
    let guard = manager.lock_idle_for_move("c").await.unwrap();
    let mut late = std::pin::pin!(manager.send_message("c", "typed meanwhile", None, None));
    std::future::poll_fn(|cx| {
        assert!(late.as_mut().poll(cx).is_pending());
        std::task::Poll::Ready(())
    })
    .await;
    record_hand_over(&deps);
    manager.stop_resting_source("c", &guard).await;
    drop(guard);
    let refused = late.await.unwrap_err().to_string();
    assert!(refused.contains("on its way to a teammate"), "{refused}");
    assert!(sent(&session).is_empty());
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
    assert_eq!(session.inner.kill_count.load(Ordering::SeqCst), 1);
    assert!(
        manager.get_chat("c").unwrap().moved.is_none(),
        "it may come back"
    );

    end_hand_over(&deps);
    assert!(manager.refuse_if_read_only("c").is_ok());
}
