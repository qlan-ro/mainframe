//! A steer whose agent process ends while the steer is being written.

use super::tests::{busy, prompt};
use super::*;
use crate::chat_manager::idle_test_session::IdleTestSession;

/// The exit drops the half-written steer, whose write then fails as never
/// delivered: the prompt follows the turn it is sent as instead.
#[tokio::test(flavor = "multi_thread")]
async fn a_steer_resent_after_an_exit_mid_write_is_inserted_with_its_turn() {
    let mut steering = IdleTestSession::new();
    steering.can_steer = true;
    steering.replay_ack = true;
    let (manager, session) = busy(steering).await;
    let sink = session.sink.lock_recover().clone().unwrap();
    *session.during_steer.lock_recover() = Some(Box::pin(async move { sink.on_exit(Some(1)) }));
    *session.steer_failure.lock_recover() = Some(AdapterError::NotSpawned("s".into()));

    let submission = prompt("join", PromptRoute::Steer, Some("m1"));
    let admission = manager.submit_prompt("c", submission).await.unwrap();
    assert!(matches!(admission, PromptAdmission::Inserted(id) if id == "m1"));
    assert_eq!(*session.steered.lock_recover(), ["join"]);
    assert_eq!(
        session.sent.lock_recover()[1],
        ("join".into(), Some("m1".into()))
    );
}
