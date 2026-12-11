use super::*;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

fn failing_refresh(calls: Arc<AtomicUsize>) -> RefreshFn {
    Arc::new(move || {
        let calls = Arc::clone(&calls);
        Box::pin(async move {
            calls.fetch_add(1, Ordering::SeqCst);
            Err(SeamError::msg("spawn failed"))
        })
    })
}

async fn settle() {
    for _ in 0..8 {
        tokio::task::yield_now().await;
    }
}

async fn advance(ms: u64) {
    tokio::time::advance(Duration::from_millis(ms)).await;
    settle().await;
}

/// One warm-up pull on start regardless of clients, then a timer pull only while
/// a client is connected; failed pulls never stop the cadence and `stop` does.
#[tokio::test(start_paused = true)]
async fn pulls_once_on_start_then_only_with_clients_until_stopped() {
    let calls = Arc::new(AtomicUsize::new(0));
    let connected = Arc::new(AtomicBool::new(false));
    let connected_for_dep = Arc::clone(&connected);
    let mut scheduler = ClaudeQuotaScheduler::new(ClaudeQuotaSchedulerDeps {
        refresh: failing_refresh(Arc::clone(&calls)),
        has_clients: Arc::new(move || connected_for_dep.load(Ordering::SeqCst)),
        interval_ms: Some(1000),
    });
    let pulls = || calls.load(Ordering::SeqCst);
    scheduler.start();
    settle().await;
    assert_eq!(pulls(), 1, "warm-up pull without clients");
    advance(1000).await;
    assert_eq!(pulls(), 1, "tick without clients skipped");

    connected.store(true, Ordering::SeqCst);
    advance(1000).await;
    assert_eq!(pulls(), 2, "tick with a client pulls after a failed pull");
    advance(1000).await;
    assert_eq!(pulls(), 3, "still ticking after repeated failures");

    scheduler.stop();
    advance(5000).await;
    assert_eq!(pulls(), 3, "stop halts timer pulls");
}
