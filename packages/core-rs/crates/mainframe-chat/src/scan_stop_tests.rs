use super::*;
use crate::test_support::FakeDeps;

#[tokio::test]
async fn stop_auto_scan_cancels_the_initial_pass() {
    let deps = FakeDeps::arc();
    let service = ExternalSessionService::new(deps.clone(), ChatShared::new(deps.clone()));

    service.start_auto_scan("p1");
    service.stop_auto_scan("p1");
    tokio::task::yield_now().await;

    assert!(deps.events().is_empty());
}
