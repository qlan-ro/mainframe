use super::*;

#[tokio::test(start_paused = true)]
async fn queue_read_failure_keeps_the_release_and_rechecks() {
    let (manager, _session) = held_codex_prompt().await;
    let uuid = manager.shared.deps.idle_queue_list("c").unwrap()[0]
        .uuid
        .clone();
    manager.force_release("c", &uuid);
    crate::test_support::FAIL_QUEUE_READ.set(true);
    advance(10).await;
    crate::test_support::FAIL_QUEUE_READ.set(false);
    assert!(manager.shared.release_forced("c", &uuid));
    let rechecks = manager.shared.hold_rechecks.load(Ordering::SeqCst);
    assert!(rechecks > 0);
    advance(10).await;
    assert!(manager.shared.hold_rechecks.load(Ordering::SeqCst) > rechecks);
}
