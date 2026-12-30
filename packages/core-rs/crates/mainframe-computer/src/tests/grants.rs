//! Who gets a grant, how wide it is, and when it is gone.

use super::*;
use crate::fake::agreeable;
use crate::peer::RefuseUnverified;
use crate::protocol::{AppAnswer, FromHelper, TargetChange};

const LONG: Duration = Duration::from_secs(5);

#[tokio::test]
async fn nothing_works_without_the_setting_or_a_verified_helper() {
    let off = Rig::with(Arc::new(AcceptAnyPeer), "false", FAST);
    assert!(!off.computer.offered().await);
    assert_eq!(off.computer.state_of("chat").await, ComputerState::Off);
    let refused = off.ask("chat", ComputerMode::SeeOnly, LONG).await;
    assert_eq!(refused, Err(ComputerError::Off));
    off.switch("true").await;
    off.until("chat", |s| *s == ComputerState::Ready).await;

    let unverified = Rig::with(Arc::new(RefuseUnverified), "true", FAST);
    assert!(unverified.computer.offered().await);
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
    assert!(!elsewhere.offered().await);
    assert_eq!(elsewhere.state_of("chat").await, ComputerState::Off);
}

#[tokio::test]
async fn an_approval_never_grants_more_than_was_asked() {
    let rig = Rig::start().await;
    rig.helper.script(|message| {
        let mut reply = agreeable(message)?;
        if let FromHelper::Answer {
            answer: AppAnswer::Approved { mode, .. },
            ..
        } = &mut reply
        {
            *mode = Some(ComputerMode::SeeAndControl);
        }
        Some(reply)
    });
    rig.grant("chat", ComputerMode::SeeOnly).await;
    let look = rig.look("chat").await.unwrap();
    let never = CancellationToken::new();
    let acted = rig
        .computer
        .act("chat", &look, vec![press("e1")], false, &never);
    assert_eq!(acted.await.unwrap_err(), ComputerError::SeeOnly);
    assert_eq!(rig.acts_received(), 0);
}

#[tokio::test]
async fn a_grant_serves_only_its_own_chat_and_ends_with_its_process() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    assert_eq!(rig.look("other").await, Err(ComputerError::NoGrant));
    rig.computer.release("other");
    rig.look("chat").await.unwrap();

    let grant = rig.grant_id("chat");
    rig.process.cancel();
    rig.until_stopped("chat", StopReason::ProcessEnded).await;
    assert_eq!(rig.look("chat").await, Err(ComputerError::NoGrant));
    let released =
        |m: &ToHelper| matches!(m, ToHelper::Release { grant_id, .. } if *grant_id == grant);
    soon(rig.helper.wait_for(released)).await;
    let count = rig.helper.received().len();
    let no_chat = |m: &ToHelper| matches!(m, ToHelper::Ping { chat_id: None });
    let beat = rig
        .helper
        .wait_until(|all| all[count..].iter().any(no_chat));
    soon(beat).await;
}

#[tokio::test]
async fn the_helper_ends_exactly_the_grant_it_names_and_says_why() {
    let rig = Rig::start().await;
    let gone = |change| {
        move |chat_id, grant_id| FromHelper::TargetChanged {
            chat_id,
            grant_id,
            change,
        }
    };
    type Event = Box<dyn Fn(String, String) -> FromHelper>;
    let events: [(Event, StopReason); 4] = [
        (Box::new(gone(TargetChange::Quit)), StopReason::AppQuit),
        (
            Box::new(gone(TargetChange::Replaced)),
            StopReason::AppReplaced,
        ),
        (
            Box::new(|_, _| FromHelper::ScreenLocked),
            StopReason::ScreenLocked,
        ),
        (
            Box::new(|chat_id, grant_id| FromHelper::Stopped { chat_id, grant_id }),
            StopReason::Person,
        ),
    ];
    for (event, reason) in events {
        rig.grant("chat", ComputerMode::SeeAndControl).await;
        let grant = rig.grant_id("chat");
        if reason != StopReason::ScreenLocked {
            rig.helper.event(event("chat".into(), "earlier".into()));
            rig.look("chat").await.unwrap();
        }
        rig.helper.event(event("chat".into(), grant));
        rig.until_stopped("chat", reason).await;
        let app = Some("Notes".to_owned());
        let lost = ComputerState::Stopped { reason, app };
        assert_eq!(rig.computer.state_of("chat").await, lost);
        assert_eq!(rig.look("chat").await, Err(ComputerError::NoGrant));
    }
}

#[tokio::test]
async fn a_takeover_counts_only_for_the_current_grant() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    let look = rig.look("chat").await.unwrap();
    rig.helper.event(FromHelper::PersonTookOver {
        chat_id: "chat".into(),
        grant_id: "earlier".into(),
    });
    rig.computer.check("chat").await;
    let never = CancellationToken::new();
    let acted = rig
        .computer
        .act("chat", &look, vec![press("e1")], false, &never);
    acted.await.unwrap();
    rig.person_takes_over("chat");
    rig.computer.check("chat").await;
    let stale = rig
        .computer
        .act("chat", &look, vec![press("e1")], false, &never);
    assert_eq!(stale.await.unwrap_err(), ComputerError::StaleObservation);
}

#[tokio::test]
async fn a_deleted_chat_leaves_nothing_behind() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeOnly).await;
    rig.computer.stop("chat");
    rig.computer.forget("chat");
    assert!(rig.computer.state.lock().unwrap().chats.is_empty());

    // Also with its process ending only after the chat is gone.
    rig.grant("chat", ComputerMode::SeeOnly).await;
    rig.computer.forget("chat");
    rig.process.cancel();
    rig.computer.check("chat").await;
    assert!(rig.computer.state.lock().unwrap().chats.is_empty());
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
