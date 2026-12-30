//! Versions, connections, and messages from a newer helper.

use super::*;
use crate::protocol::{OutcomeStatus, PROTOCOL_VERSION};
use serde_json::json;
use tokio::io::AsyncReadExt as _;
use tokio::net::UnixStream;

#[tokio::test]
async fn new_types_and_values_do_not_end_the_connection() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    let look = rig.look("chat").await.unwrap();
    rig.send(&json!({ "type": "somethingNew", "x": 1 }));
    rig.send(&json!({ "type": "permissionsChanged", "missingPermissions": ["microphone"] }));
    rig.send(&json!({ "type": "permissionsChanged", "missingPermissions": [] }));
    rig.send(&json!({ "type": "answer", "id": 90, "answer": { "answer": "askedTwice", "x": 1 } }));
    rig.send(
        &json!({ "type": "answer", "id": 91, "answer": { "answer": "approved",
        "grantId": "g", "app": { "name": "N", "bundleId": "b" }, "mode": "hearOnly" } }),
    );
    rig.send(&json!({ "type": "failed", "id": 92, "reason": "newReason" }));

    // Nobody can say what a new status means for the action.
    rig.helper.script(|_| None);
    let never = CancellationToken::new();
    let act = rig
        .computer
        .act("chat", &look, vec![press("e1")], false, &never);
    let (acted, ()) = tokio::join!(act, async {
        rig.until_acts(1).await;
        let received = rig.helper.received();
        let id = received.iter().find_map(|m| match m {
            ToHelper::Act { id, .. } => Some(*id),
            _ => None,
        });
        rig.send(&json!({ "type": "acted", "id": id, "outcomes": [{ "status": "halfDone" }] }));
    });
    assert_eq!(acted.unwrap().outcomes[0].status, OutcomeStatus::Unknown);

    // Still the first connection, so still the same grant.
    rig.send(&json!({ "type": "targetChanged", "chatId": "chat",
        "grantId": rig.grant_id("chat"), "change": "moved" }));
    rig.until_stopped("chat", StopReason::AppQuit).await;
}

#[tokio::test]
async fn a_helper_of_another_version_quits_and_is_reported_once() {
    let mut rig = Rig::start().await;
    rig.helper.kill();
    rig.until("chat", |s| *s == ComputerState::HelperMissing)
        .await;
    let told = rig.changes.borrow().len();
    for _ in 0..3 {
        let other = FakeHelper::start_version(&rig.socket, PROTOCOL_VERSION + 1).unwrap();
        soon(other.finished()).await;
        rig.until("chat", |s| *s == ComputerState::HelperIncompatible)
            .await;
    }
    assert_eq!(rig.changes.borrow().len(), told + 1);
    let refused = rig
        .ask("chat", ComputerMode::SeeOnly, Duration::from_secs(5))
        .await;
    assert_eq!(refused, Err(ComputerError::HelperIncompatible));
    rig.restart_helper();
    rig.until("chat", |s| *s == ComputerState::Ready).await;
}

#[tokio::test]
async fn only_a_peer_that_proved_itself_takes_the_single_place() {
    let mut rig = Rig::start().await;
    rig.helper.kill();
    rig.until("chat", |s| *s == ComputerState::HelperMissing)
        .await;
    // Bound before the daemon's next try, so this one is first in line.
    rig.helper = FakeHelper::start(&rig.socket).unwrap();
    let _silent = UnixStream::connect(&rig.socket).await.unwrap();
    rig.until("chat", |s| *s == ComputerState::Ready).await;

    let mut second = UnixStream::connect(&rig.socket).await.unwrap();
    let hello = ToHelper::Hello {
        protocol: PROTOCOL_VERSION,
        switch_id: "s_1".into(),
        daemon_version: "second".into(),
    };
    crate::frame::write_frame(&mut second, &hello, 1_024)
        .await
        .unwrap();
    assert_eq!(soon(second.read(&mut [0; 8])).await.unwrap(), 0);
    rig.grant("chat", ComputerMode::SeeOnly).await;
}
