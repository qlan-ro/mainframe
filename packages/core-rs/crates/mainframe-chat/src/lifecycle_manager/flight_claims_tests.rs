use super::*;
use crate::lifecycle_manager::tests::{fake, manager};
use crate::test_support::test_chat;
use std::any::Any;

fn claims_manager() -> Arc<ChatLifecycleManager> {
    Arc::new(manager(fake(test_chat("c1"), Vec::new())))
}

#[tokio::test]
async fn an_offload_claim_is_refused_while_the_chat_is_busy_and_free_again_after() {
    let mgr = claims_manager();
    for busy in ["load", "spawn", "offload", "send"] {
        let claim: Box<dyn Any> = match busy {
            "load" => Box::new(mgr.guards.lock().unwrap().loading.claim("c1").unwrap()),
            "spawn" => Box::new(mgr.guards.lock().unwrap().starting.claim("c1").unwrap()),
            "offload" => Box::new(mgr.try_claim_offload("c1").unwrap()),
            _ => Box::new(mgr.begin_send("c1").await),
        };
        assert!(mgr.try_claim_offload("c1").is_none(), "during a {busy}");
        drop(claim);
        assert!(mgr.try_claim_offload("c1").is_some(), "after a {busy}");
    }
}

#[tokio::test]
async fn a_send_and_a_start_wait_out_an_offload_before_they_register() {
    let mgr = claims_manager();
    let offload = mgr.try_claim_offload("c1").unwrap();
    let (sender, starter) = (mgr.clone(), mgr.clone());
    let send = tokio::spawn(async move { drop(sender.begin_send("c1").await) });
    let start = tokio::spawn(async move { starter.claim_start("c1").await });
    tokio::task::yield_now().await;
    assert!(!send.is_finished(), "the send waits");
    assert!(!start.is_finished(), "the start waits");
    assert!(
        !mgr.await_starting("c1").await,
        "a waiting start is not registered"
    );

    drop(offload);
    let (send, start) = tokio::time::timeout(std::time::Duration::from_secs(1), async {
        tokio::join!(send, start)
    })
    .await
    .unwrap();
    send.unwrap();
    let super::StartSlot::Claimed(start) = start.unwrap() else {
        panic!("the start leads");
    };
    assert!(mgr.try_claim_offload("c1").is_none());
    drop(start);
    assert!(mgr.try_claim_offload("c1").is_some());
}

/// A send registering between maintenance's busy check and its reservation
/// sees no reservation, so the claim has to give the chat back.
#[tokio::test(flavor = "multi_thread")]
async fn a_send_registered_while_maintenance_reserves_keeps_the_chat() {
    let mgr = claims_manager();
    let reserved = mgr.shared.maintenance.reserved.lock().unwrap();
    let claimer = mgr.clone();
    let claim = tokio::task::spawn_blocking(move || claimer.try_claim_maintenance("c1").is_some());
    // The flight claim shows once the busy check has passed; the claim then parks on the reservation.
    while !mgr.guards.lock().unwrap().maintenance.contains_key("c1") {
        std::thread::yield_now();
    }
    mgr.guards.lock().unwrap().sending.insert("c1".into(), 1);
    drop(reserved);
    assert!(
        !claim.await.unwrap(),
        "maintenance reserved a chat a send had taken"
    );
    assert!(!mgr.shared.maintenance.active("c1"));
    mgr.guards.lock().unwrap().sending.remove("c1");
    assert!(mgr.try_claim_maintenance("c1").is_some());
}

/// An archive waits out a start already in flight, and holds new starts until it lets go.
#[tokio::test(flavor = "multi_thread")]
async fn closing_waits_out_a_running_start_and_holds_off_new_ones() {
    let mgr = claims_manager();
    let super::StartSlot::Claimed(running) = mgr.claim_start("c1").await else {
        panic!("the first start leads");
    };
    let closer = mgr.clone();
    let mut closing = tokio::spawn(async move { closer.claim_closing(&["side", "c1"]).await });
    let waited = tokio::time::timeout(std::time::Duration::from_millis(50), &mut closing).await;
    assert!(waited.is_err(), "the archive waits for the running start");

    drop(running);
    let held = tokio::time::timeout(std::time::Duration::from_secs(1), closing)
        .await
        .expect("the archive proceeds once the start ends")
        .unwrap();
    let starter = mgr.clone();
    let mut next = tokio::spawn(async move { starter.claim_start("side").await });
    let waited = tokio::time::timeout(std::time::Duration::from_millis(50), &mut next).await;
    assert!(waited.is_err(), "a new start waits for the archive");

    drop(held);
    let slot = tokio::time::timeout(std::time::Duration::from_secs(1), next)
        .await
        .expect("a refused or finished archive lets the start in")
        .unwrap();
    assert!(matches!(slot, super::StartSlot::AfterClose));
}
