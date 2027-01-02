use super::*;

fn end_hand_over(deps: &FakeDeps) {
    use mainframe_db::person_handoffs::release;
    let db = deps.store.idle_db.get().unwrap();
    db.call_blocking(|d| release(d.connection(), "c", Some("offer")))
        .unwrap();
}

async fn assert_waits<T>(mut late: std::pin::Pin<&mut impl Future<Output = T>>) {
    std::future::poll_fn(|cx| {
        assert!(late.as_mut().poll(cx).is_pending());
        std::task::Poll::Ready(())
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chat_on_its_way_to_a_teammate_rests_until_the_offer_ends() {
    let (manager, deps, session) = fixture(claude()).await;
    let guard = manager.lock_idle_for_move("c").await.unwrap();
    let mut late = std::pin::pin!(manager.send_message("c", "typed meanwhile", None, None));
    assert_waits(late.as_mut()).await;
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

/// A side chat opens only where its parent's folder exists.
async fn in_a_folder() -> (Arc<ChatManager>, Arc<FakeDeps>, Arc<IdleTestSession>) {
    std::fs::create_dir_all("/tmp/test").unwrap();
    fixture(claude()).await
}

#[tokio::test]
async fn a_side_chat_neither_opens_during_the_move_nor_takes_messages_after_it() {
    let (manager, deps, _session) = in_a_folder().await;
    let guard = manager.lock_idle_for_move("c").await.unwrap();
    let refused = manager.open_side_chat("c").await.unwrap_err();
    assert_eq!(refused, crate::chat_manager::OpenSideChatError::Moving);
    drop(guard);

    let side = manager.open_side_chat("c").await.unwrap();
    let guard = manager.lock_idle_for_move("c").await.unwrap();
    let mut waiting = std::pin::pin!(manager.send_message(&side.id, "go on", None, None));
    assert_waits(waiting.as_mut()).await;
    record_move(&deps);
    drop(guard);
    assert!(refused_as_moved(waiting.await));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_side_chat_that_opens_as_the_move_begins_is_held_by_it() {
    let (manager, deps, _session) = in_a_folder().await;
    let (opening, opens) = tokio::sync::oneshot::channel();
    let source = manager.handoff_locks.get("maintenance:c");
    let wait_for_the_move = move || {
        opening.send(()).unwrap();
        let began = std::time::Instant::now();
        while source.try_lock().is_ok() {
            assert!(began.elapsed().as_secs() < 5, "the move never began");
            std::thread::yield_now();
        }
    };
    *deps.store.side_chat_hook.lock_recover() = Some(Box::new(wait_for_the_move));
    let opener = manager.clone();
    let opened = tokio::spawn(async move { opener.open_side_chat("c").await });
    opens.await.unwrap();

    let guard = manager.lock_idle_for_move("c").await.unwrap();

    assert!(opened.await.unwrap().is_ok());
    assert!(guard._side_chat.is_some());
}

#[tokio::test]
async fn a_late_discard_keeps_the_side_chat_opened_after_it() {
    let (manager, _deps, _session) = in_a_folder().await;
    let opened = manager.open_side_chat("c").await.unwrap();

    manager.forget_side_chat("c", "discarded earlier");
    assert_eq!(manager.side_chat_of("c"), Some(opened.id.clone()));

    manager.discard_chat(&opened.id).await.unwrap();
    assert_eq!(manager.side_chat_of("c"), None);
}
