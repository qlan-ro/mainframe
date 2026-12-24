use super::*;

#[tokio::test]
async fn an_unreadable_history_neither_ends_nor_offers_the_share() {
    let stub = Arc::new(Stub::default());
    let cloud = cloud(Arc::clone(&stub)).await;
    let w = Worker::start(reviewed()).await;
    let source = w.share(&cloud.endpoint, Some("rewritten")).await;
    w.history.fail.store(true, Ordering::SeqCst);
    let task = sharing(&w, cloud, source);
    until("a second failed read", || {
        w.history.loads.load(Ordering::SeqCst) >= 2
    })
    .await;
    assert!(stub.actions().is_empty());
    assert_eq!(w.rows().await, (1, 0));
    w.history.fail.store(false, Ordering::SeqCst);
    tokio::time::timeout(Duration::from_secs(10), task)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(stub.actions(), ["end history_changed"]);
}
