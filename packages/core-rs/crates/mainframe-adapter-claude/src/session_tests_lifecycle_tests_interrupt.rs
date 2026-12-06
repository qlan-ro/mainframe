use super::*;

#[tokio::test(start_paused = true)]
async fn result_cancels_both_interrupt_fallbacks() {
    let s = session();
    let (child, ctrl) = test_child();
    s.set_child_for_test(child);
    s.interrupt().await.unwrap();
    tokio::task::yield_now().await;
    s.interrupt().await.unwrap();
    tokio::task::yield_now().await;
    crate::events::handle_stdout(
        &s,
        b"{\"type\":\"result\",\"subtype\":\"success\"}\n",
        &NullSink,
    );
    tokio::time::advance(Duration::from_secs(11)).await;
    tokio::task::yield_now().await;
    assert!(ctrl.signals.lock().unwrap().is_empty());
}
