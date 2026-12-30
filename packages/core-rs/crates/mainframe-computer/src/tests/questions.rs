//! Asking for an app: what an answer means, and that none gets lost.

use super::*;
use crate::fake::agreeable;
use crate::protocol::{AppAnswer, Reason};
use mainframe_types::computer::{ComputerApp, ComputerPermission, ComputerQuestion};

const LONG: Duration = Duration::from_secs(5);
const SHORT: Duration = Duration::from_millis(20);

fn answer(rig: &Rig, answer: AppAnswer) {
    rig.helper.script(move |message| match message {
        ToHelper::RequestApp { id, .. } => Some(FromHelper::Answer {
            id: *id,
            answer: answer.clone(),
        }),
        other => agreeable(other),
    });
}

/// The person takes their time: the test answers itself.
fn no_answer(rig: &Rig) {
    rig.helper.script(|message| match message {
        ToHelper::RequestApp { .. } => None,
        other => agreeable(other),
    });
}

fn approved(mode: Option<ComputerMode>, bundle_id: &str) -> AppAnswer {
    AppAnswer::Approved {
        grant_id: "g".into(),
        app: ComputerApp {
            name: "Notes".into(),
            bundle_id: bundle_id.into(),
        },
        mode,
    }
}

async fn poll(rig: &Rig) -> Result<ComputerState, ComputerError> {
    rig.ask("chat", ComputerMode::SeeOnly, SHORT).await
}

/// Answers the newest question while no call waits for it.
async fn answer_between_polls(rig: &Rig, answer: AppAnswer) {
    let before = rig.questions_received().len();
    assert_eq!(poll(rig).await, Ok(ComputerState::WaitingForApproval));
    let asked = |all: &[ToHelper]| {
        let asked = all.iter();
        asked
            .filter(|m| matches!(m, ToHelper::RequestApp { .. }))
            .count()
            > before
    };
    soon(rig.helper.wait_until(asked)).await;
    let id = *rig.questions_received().last().unwrap();
    rig.helper.event(FromHelper::Answer { id, answer });
    rig.until("chat", |s| *s != ComputerState::WaitingForApproval)
        .await;
}

#[tokio::test]
async fn an_approval_between_two_polls_is_kept_and_asked_for_once() {
    let rig = Rig::start().await;
    no_answer(&rig);
    answer_between_polls(
        &rig,
        approved(Some(ComputerMode::SeeOnly), "com.apple.Notes"),
    )
    .await;
    for _ in 0..2 {
        assert!(matches!(poll(&rig).await, Ok(ComputerState::Active { .. })));
    }
    assert_eq!(rig.questions_received().len(), 1);
    rig.look("chat").await.unwrap();

    // Anything else is a new question, and the old grant ends before it.
    let control = rig.ask("chat", ComputerMode::SeeAndControl, SHORT).await;
    assert_eq!(control, Ok(ComputerState::WaitingForApproval));
    soon(rig.helper.wait_until(|all| {
        let last: Vec<_> = all
            .iter()
            .filter(|m| !matches!(m, ToHelper::Ping { .. }))
            .collect();
        matches!(
            last.as_slice(),
            [.., ToHelper::Release { grant_id, .. }, ToHelper::RequestApp { .. }] if grant_id == "g"
        )
    }))
    .await;
}

#[tokio::test]
async fn a_no_or_an_expiry_between_two_polls_reaches_the_next_call_once() {
    let rig = Rig::start().await;
    no_answer(&rig);
    for (answer, heard) in [
        (AppAnswer::Denied, ComputerError::Denied),
        (AppAnswer::Expired, ComputerError::Expired),
    ] {
        answer_between_polls(&rig, answer).await;
        let asked = rig.questions_received().len();
        assert_eq!(poll(&rig).await, Err(heard));
        assert_eq!(rig.questions_received().len(), asked);
    }
    assert_eq!(poll(&rig).await, Ok(ComputerState::WaitingForApproval));
}

#[tokio::test]
async fn only_a_no_is_reported_as_the_persons() {
    let rig = Rig::start().await;
    let missing = vec![ComputerPermission::Accessibility];
    let permission = AppAnswer::PermissionMissing {
        missing_permissions: missing.clone(),
    };
    for (reply, heard) in [
        (AppAnswer::Denied, Err(ComputerError::Denied)),
        (AppAnswer::Expired, Err(ComputerError::Expired)),
        (AppAnswer::NotFound, Err(ComputerError::NotFound)),
        (AppAnswer::NotRunning, Err(ComputerError::NotRunning)),
        (AppAnswer::Blocked, Err(ComputerError::Blocked)),
        (AppAnswer::Busy, Err(ComputerError::OtherChat)),
        (AppAnswer::CoolingDown, Err(ComputerError::CoolingDown)),
        (AppAnswer::Unknown, Err(ComputerError::NotAnswered)),
        (
            approved(None, "com.apple.Notes"),
            Err(ComputerError::NotAnswered),
        ),
        (
            approved(Some(ComputerMode::SeeOnly), "com.apple.Terminal"),
            Err(ComputerError::Blocked),
        ),
        (permission, Ok(ComputerState::PermissionMissing { missing })),
    ] {
        answer(&rig, reply);
        let said = rig.ask("chat", ComputerMode::SeeOnly, LONG).await;
        assert_eq!(said, heard);
        assert_eq!(rig.look("chat").await, Err(ComputerError::NoGrant));
    }
    rig.helper.script(|message| match message {
        ToHelper::RequestApp { id, .. } => Some(FromHelper::Failed {
            id: *id,
            reason: Reason::Other,
        }),
        other => agreeable(other),
    });
    let said = rig.ask("chat", ComputerMode::SeeOnly, LONG).await;
    assert_eq!(said, Err(ComputerError::NotAnswered));
}

#[tokio::test]
async fn a_blocked_app_is_refused_without_asking_anyone() {
    let rig = Rig::start().await;
    let ask = rig.ask_for("com.apple.Terminal", "chat", ComputerMode::SeeOnly, LONG);
    assert_eq!(ask.await, Err(ComputerError::Blocked));
    assert!(rig.questions_received().is_empty());
}

#[tokio::test]
async fn after_a_stop_the_chat_may_ask_again_only_once_the_person_wrote() {
    let rig = Rig::start().await;
    no_answer(&rig);
    assert_eq!(poll(&rig).await, Ok(ComputerState::WaitingForApproval));
    let other = rig.ask("other", ComputerMode::SeeOnly, SHORT).await;
    assert_eq!(other, Err(ComputerError::OtherChat));
    let (stopped, ()) = tokio::join!(rig.ask("chat", ComputerMode::SeeOnly, LONG), async {
        tokio::task::yield_now().await;
        rig.computer.stop("chat");
    });
    assert_eq!(stopped, Err(ComputerError::StoppedByPerson));
    rig.until_stopped("chat", StopReason::Person).await;
    // The open question goes with it.
    soon(
        rig.helper
            .wait_for(|m| matches!(m, ToHelper::Cancel { request_id: 1, .. })),
    )
    .await;

    rig.helper.script(agreeable);
    assert_eq!(poll(&rig).await, Err(ComputerError::StoppedByPerson));
    rig.grant("other", ComputerMode::SeeOnly).await;
    rig.computer.release("other");
    let told = rig.changes.borrow().len();
    rig.computer.person_spoke("chat");
    assert_eq!(rig.computer.state_of("chat").await, ComputerState::Ready);
    assert_eq!(rig.changes.borrow()[told..], [Change::Chat("chat".into())]);
    rig.grant("chat", ComputerMode::SeeOnly).await;

    // A Stop with nothing to end counts as well, an app that quit doesn't.
    rig.computer.release("chat");
    rig.computer.stop("chat");
    assert_eq!(poll(&rig).await, Err(ComputerError::StoppedByPerson));
}

/// The helper says that a panel opened or closed. Woken only by what the
/// daemon announces.
async fn panel(rig: &Rig, chat: &str, question: Option<ComputerQuestion>) {
    let waiting = question.is_some();
    let mut changes = rig.changes.clone();
    let chat_id = chat.to_owned();
    rig.helper
        .event(FromHelper::WaitingForPerson { chat_id, waiting });
    soon(async {
        while rig.computer.question(chat) != question {
            changes.changed().await.unwrap();
        }
    })
    .await;
}

#[tokio::test]
async fn a_chat_waits_for_the_person_only_while_the_helper_shows_a_panel() {
    let rig = Rig::start().await;
    no_answer(&rig);
    assert_eq!(poll(&rig).await, Ok(ComputerState::WaitingForApproval));
    // An always allowed app opens no panel.
    assert_eq!(rig.computer.question("chat"), None);
    panel(&rig, "chat", Some(ComputerQuestion::App)).await;
    assert_eq!(rig.computer.question("other"), None);
    rig.computer.stop("chat");
    assert_eq!(rig.computer.question("chat"), None);
    let ended = Change::Waiting("chat".into());
    assert_eq!(rig.changes.borrow().last(), Some(&ended));

    // A risky button, with the app already approved.
    rig.helper.script(agreeable);
    rig.grant("other", ComputerMode::SeeAndControl).await;
    for question in [Some(ComputerQuestion::Press), None] {
        panel(&rig, "other", question).await;
        let state = rig.computer.state_of("other").await;
        assert!(matches!(
            state,
            ComputerState::Active { press_waiting, .. } if press_waiting == question.is_some()
        ));
    }
}

#[tokio::test]
async fn a_question_nobody_answered_leaves_a_line_until_the_person_writes_and_can_be_asked_again() {
    let rig = Rig::start().await;
    no_answer(&rig);
    answer_between_polls(&rig, AppAnswer::Expired).await;
    let reason = StopReason::NotAnswered;
    let unanswered = ComputerState::Stopped { reason, app: None };
    assert_eq!(rig.computer.state_of("chat").await, unanswered);

    let asked = rig.questions_received().len();
    rig.computer.person_spoke("chat");
    assert_eq!(rig.computer.state_of("chat").await, ComputerState::Ready);
    assert_eq!(poll(&rig).await, Ok(ComputerState::WaitingForApproval));
    assert_eq!(rig.questions_received().len(), asked + 1);
}
