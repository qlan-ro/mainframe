//! Who gets a grant, how wide it is, and when it is gone.

use super::*;
use crate::fake::agreeable;
use crate::peer::RefuseUnverified;
use crate::protocol::{AppAnswer, FromHelper, TargetChange};
use mainframe_types::computer::ComputerPermission;

const LONG: Duration = Duration::from_secs(5);

fn answer(rig: &Rig, answer: AppAnswer) {
    rig.helper.script(move |message| match message {
        ToHelper::RequestApp { id, .. } => Some(FromHelper::Answer {
            id: *id,
            answer: answer.clone(),
        }),
        other => agreeable(other),
    });
}

#[tokio::test]
async fn nothing_is_offered_without_the_setting_or_a_verified_helper() {
    let off = Rig::with(Arc::new(AcceptAnyPeer), "false", FAST);
    assert!(!off.computer.offered().await);
    assert_eq!(off.computer.state_of("chat").await, ComputerState::Off);
    let refused = off.ask("chat", ComputerMode::SeeOnly, LONG).await;
    assert_eq!(refused, Err(ComputerError::Off));
    off.switch("true").await;
    off.until("chat", |s| *s == ComputerState::Ready).await;

    let unverified = Rig::with(Arc::new(RefuseUnverified), "true", FAST);
    let refused = unverified.ask("chat", ComputerMode::SeeOnly, LONG).await;
    assert_eq!(refused, Err(ComputerError::HelperMissing));
    assert!(unverified.helper.received().is_empty());

    // Not a person's own Mac: a project worker, a shared bot's host, Linux.
    let elsewhere = ComputerUse::new(ComputerConfig {
        socket: "/unused/helper.sock".into(),
        daemon_version: "test".into(),
        supported: false,
        settings: off.settings.clone(),
        peer: Arc::new(AcceptAnyPeer),
        timing: FAST,
        on_change: Box::new(|_| ()),
    });
    assert!(elsewhere.start().is_none());
    assert_eq!(elsewhere.state_of("chat").await, ComputerState::Off);
}

#[tokio::test]
async fn an_answer_decides_and_never_grants_more_than_was_asked() {
    let rig = Rig::start().await;
    answer(&rig, AppAnswer::Denied);
    let denied = rig.ask("chat", ComputerMode::SeeOnly, LONG).await;
    assert_eq!(denied, Err(ComputerError::Denied));
    assert_eq!(rig.look("chat").await, Err(ComputerError::NoGrant));

    answer(&rig, AppAnswer::Expired);
    let expired = rig.ask("chat", ComputerMode::SeeOnly, LONG).await;
    assert_eq!(expired, Err(ComputerError::Expired));

    let missing = vec![ComputerPermission::Accessibility];
    answer(
        &rig,
        AppAnswer::PermissionMissing {
            missing_permissions: missing.clone(),
        },
    );
    let state = rig.ask("chat", ComputerMode::SeeOnly, LONG).await.unwrap();
    assert_eq!(state, ComputerState::PermissionMissing { missing });

    rig.helper.script(|message| {
        let mut reply = agreeable(message)?;
        if let FromHelper::Answer {
            answer: AppAnswer::Granted { mode, .. },
            ..
        } = &mut reply
        {
            *mode = ComputerMode::SeeAndControl;
        }
        Some(reply)
    });
    rig.grant("chat", ComputerMode::SeeOnly).await;
    let look = rig.look("chat").await.unwrap();
    let never = CancellationToken::new();
    let acted = rig.computer.act("chat", &look, vec![press("e1")], &never);
    assert_eq!(acted.await.unwrap_err(), ComputerError::SeeOnly);
    assert_eq!(rig.acts_received(), 0);
}

#[tokio::test]
async fn an_open_question_can_be_waited_on_again_and_is_asked_once() {
    let rig = Rig::start().await;
    rig.helper.script(|message| match message {
        ToHelper::RequestApp { .. } => None,
        other => agreeable(other),
    });
    let short = Duration::from_millis(20);
    for _ in 0..2 {
        let state = rig.ask("chat", ComputerMode::SeeOnly, short).await;
        assert_eq!(state, Ok(ComputerState::WaitingForApproval));
    }
    soon(
        rig.helper
            .wait_for(|m| matches!(m, ToHelper::RequestApp { .. })),
    )
    .await;
    let received = rig.helper.received();
    let asked = received
        .iter()
        .filter(|m| matches!(m, ToHelper::RequestApp { .. }));
    assert_eq!(asked.count(), 1);

    let other = rig.ask("other", ComputerMode::SeeOnly, short).await;
    assert_eq!(other, Err(ComputerError::OtherChat));
    rig.computer.stop("chat");
    assert_eq!(rig.computer.state_of("chat").await, ComputerState::Stopped);
    soon(
        rig.helper
            .wait_for(|m| matches!(m, ToHelper::Release { .. })),
    )
    .await;
}

#[tokio::test]
async fn a_grant_serves_only_its_own_chat_and_ends_with_its_process() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    assert_eq!(rig.look("other").await, Err(ComputerError::NoGrant));
    rig.computer.release("other");
    rig.look("chat").await.unwrap();

    rig.process.cancel();
    rig.until("chat", |s| *s == ComputerState::Stopped).await;
    assert_eq!(rig.look("chat").await, Err(ComputerError::NoGrant));
    let released = |m: &ToHelper| matches!(m, ToHelper::Release { chat_id } if chat_id == "chat");
    soon(rig.helper.wait_for(released)).await;
    let count = rig.helper.received().len();
    let no_chat = |m: &ToHelper| matches!(m, ToHelper::Ping { chat_id: None });
    let beat = rig
        .helper
        .wait_until(|all| all[count..].iter().any(no_chat));
    soon(beat).await;
}

#[tokio::test]
async fn the_helper_ends_a_grant_when_the_app_goes_or_the_person_says_so() {
    let rig = Rig::start().await;
    let chat_id = || "chat".to_owned();
    for event in [
        FromHelper::Stopped { chat_id: chat_id() },
        FromHelper::ScreenLocked,
        FromHelper::TargetChanged {
            chat_id: chat_id(),
            change: TargetChange::Quit,
        },
        FromHelper::TargetChanged {
            chat_id: chat_id(),
            change: TargetChange::Replaced,
        },
    ] {
        rig.grant("chat", ComputerMode::SeeOnly).await;
        rig.helper.event(event);
        rig.until("chat", |s| *s == ComputerState::Stopped).await;
        assert_eq!(rig.look("chat").await, Err(ComputerError::NoGrant));
    }
}

#[tokio::test]
async fn a_lost_helper_takes_the_grant_with_it_and_a_new_one_starts_without() {
    let mut rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeOnly).await;
    rig.restart_helper();
    rig.until("chat", |s| *s == ComputerState::Disconnected)
        .await;
    rig.until("other", |s| *s == ComputerState::Ready).await;
    assert_eq!(rig.look("chat").await, Err(ComputerError::NoGrant));
    rig.grant("chat", ComputerMode::SeeOnly).await;

    // Even off and on again at once.
    rig.switch("false").await;
    rig.switch("true").await;
    rig.until("other", |s| *s == ComputerState::Ready).await;
    assert_eq!(rig.look("chat").await, Err(ComputerError::NoGrant));
}
