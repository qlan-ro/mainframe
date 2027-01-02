//! What an action may be, how it ends, and what the transcript says.

use super::*;
use crate::fake::agreeable;
use crate::protocol::{
    FromHelper, Modifier, Outcome, OutcomeStatus, Private, Reason, TargetChange,
};
use crate::view::Look;

pub(super) async fn act(
    rig: &Rig,
    look: &str,
    actions: Vec<Action>,
) -> Result<crate::Acted, ComputerError> {
    let never = CancellationToken::new();
    soon(rig.computer.act("chat", look, actions, false, &never)).await
}

fn hang_on_act(rig: &Rig) {
    rig.helper.script(|message| match message {
        ToHelper::Act { .. } => None,
        other => agreeable(other),
    });
}

fn is_act(message: &ToHelper) -> bool {
    matches!(message, ToHelper::Act { .. })
}

pub(super) fn unknown(reason: Reason) -> Outcome {
    Outcome {
        status: OutcomeStatus::Unknown,
        reason: Some(reason),
    }
}

fn act_id(received: &[ToHelper]) -> Option<u64> {
    received.iter().find_map(|message| match message {
        ToHelper::Act { id, .. } => Some(*id),
        _ => None,
    })
}

fn statuses(acted: &crate::Acted) -> Vec<OutcomeStatus> {
    acted.outcomes.iter().map(|o| o.status).collect()
}

#[tokio::test]
async fn actions_must_fit_the_latest_observation() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    let old = rig.look("chat").await.unwrap();
    let look = rig.look("chat").await.unwrap();
    let text = |text: String| Action::SetText {
        element: "e2".into(),
        text: Private(text),
    };
    let key = |key: &str| Action::Key {
        key: Private(key.into()),
        modifiers: vec![Modifier::Command],
    };
    let refused = ComputerError::ShortcutNotAllowed;
    for (look, actions, refusal) in [
        (&old, vec![press("e1")], ComputerError::StaleObservation),
        (&look, vec![], ComputerError::InvalidActions),
        (&look, vec![press("e1"); 21], ComputerError::InvalidActions),
        (&look, vec![press("e9")], ComputerError::UnknownElement),
        (
            &look,
            vec![text("x".repeat(2_001))],
            ComputerError::InvalidActions,
        ),
        (&look, vec![key("power")], ComputerError::InvalidActions),
        (&look, vec![key("v")], refused.clone()),
        (&look, vec![key("S")], refused.clone()),
        (&look, vec![key("tab")], refused),
    ] {
        assert_eq!(act(&rig, look, actions).await.unwrap_err(), refusal);
    }
    assert_eq!(rig.acts_received(), 0);

    let batch = vec![press("e1"), text("hunter2".into()), key("s"), press("e2")];
    let acted = act(&rig, &look, batch).await.unwrap();
    assert_eq!(statuses(&acted), [OutcomeStatus::Done; 4]);
    assert_eq!(
        acted.row,
        "Pressed Save, typed text, pressed a key, pressed an item in Notes"
    );
}

#[tokio::test]
async fn an_element_that_is_not_there_yet_stops_the_actions_before_it() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    let look = rig.look("chat").await.unwrap();
    let batch = vec![press("e1"), press("e9"), press("e2")];
    let acted = act(&rig, &look, batch).await.unwrap();
    let ends = [
        OutcomeStatus::Done,
        OutcomeStatus::Refused,
        OutcomeStatus::Cancelled,
    ];
    assert_eq!(statuses(&acted), ends);
    assert_eq!(acted.outcomes[1].reason, Some(Reason::ElementGone));
    let sent = rig.helper.received();
    let lengths = sent.iter().filter_map(|message| match message {
        ToHelper::Act { actions, .. } => Some(actions.len()),
        _ => None,
    });
    assert_eq!(lengths.collect::<Vec<_>>(), [1]);

    // The next actions are for what came of these.
    let view = acted.view.unwrap().observation_id;
    let again = act(&rig, &look, vec![press("e2")]).await.unwrap_err();
    assert_eq!(again, ComputerError::StaleObservation);
    let acted = act(&rig, &view, vec![press("e1"); 8]).await.unwrap();
    assert_eq!(
        acted.row,
        "Pressed Save, pressed Save, pressed Save, pressed Save, pressed Save, 3 more actions in Notes"
    );
}

#[tokio::test]
async fn outcomes_the_helper_left_out_are_unknown() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    rig.helper.script(|message| match message {
        ToHelper::Act { id, .. } => Some(FromHelper::Acted {
            id: *id,
            outcomes: vec![
                Outcome {
                    status: OutcomeStatus::Done,
                    reason: None,
                },
                Outcome {
                    status: OutcomeStatus::Refused,
                    reason: Some(Reason::SecureField),
                },
            ],
            observation: None,
            no_view: None,
        }),
        other => agreeable(other),
    });
    let look = rig.look("chat").await.unwrap();
    let acted = act(&rig, &look, vec![press("e1"); 3]).await.unwrap();
    let expected = [
        OutcomeStatus::Done,
        OutcomeStatus::Refused,
        // The helper didn't say, so nobody knows.
        OutcomeStatus::Unknown,
    ];
    assert_eq!(statuses(&acted), expected);
    assert_eq!(acted.row, "Pressed Save in Notes, then refused");
}

#[tokio::test]
async fn a_stop_leaves_a_running_action_unknown_and_reaches_the_helper() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    hang_on_act(&rig);
    let look = rig.look("chat").await.unwrap();
    let (acted, busy, ()) = tokio::join!(
        act(&rig, &look, vec![press("e1")]),
        async {
            soon(rig.helper.wait_for(is_act)).await;
            rig.look("chat").await
        },
        async {
            soon(rig.helper.wait_for(is_act)).await;
            tokio::task::yield_now().await;
            rig.computer.stop("chat");
        }
    );
    assert_eq!(busy, Err(ComputerError::Busy));
    // It was sent, so it may have happened.
    assert_eq!(acted.unwrap().outcomes, [unknown(Reason::Interrupted)]);
    let act = act_id(&rig.helper.received());
    let cancelled =
        |m: &ToHelper| matches!(m, ToHelper::Cancel { request_id, .. } if Some(*request_id) == act);
    soon(rig.helper.wait_for(cancelled)).await;
    rig.until_stopped("chat", StopReason::Person).await;
}

#[tokio::test]
async fn cancelling_one_call_or_taking_over_keeps_the_grant() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    hang_on_act(&rig);
    let look = rig.look("chat").await.unwrap();
    let cancel = CancellationToken::new();
    let (acted, ()) = tokio::join!(
        rig.computer
            .act("chat", &look, vec![press("e1")], false, &cancel),
        async {
            soon(rig.helper.wait_for(is_act)).await;
            cancel.cancel();
        }
    );
    assert_eq!(acted.unwrap().outcomes, [unknown(Reason::Interrupted)]);

    // Cancelled before it was sent, it can't have happened.
    let look = rig.look("chat").await.unwrap();
    let acted = rig
        .computer
        .act("chat", &look, vec![press("e1")], false, &cancel);
    assert_eq!(statuses(&acted.await.unwrap()), [OutcomeStatus::Cancelled]);
    assert_eq!(rig.acts_received(), 1);

    let look = rig.look("chat").await.unwrap();
    let sent = rig.acts_received();
    let (acted, ()) = tokio::join!(act(&rig, &look, vec![press("e1")]), async {
        rig.until_acts(sent + 1).await;
        rig.person_takes_over("chat");
    });
    assert_eq!(acted.unwrap().outcomes, [unknown(Reason::PersonTookOver)]);
    rig.look("chat").await.unwrap();
}

#[tokio::test]
async fn an_action_nobody_saw_the_end_of_is_unknown_and_never_sent_again() {
    let mut rig = Rig::start().await;
    hang_on_act(&rig);

    // No answer in time.
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    let look = rig.look("chat").await.unwrap();
    let acted = act(&rig, &look, vec![press("e1")]).await.unwrap();
    assert_eq!(acted.outcomes[0].status, OutcomeStatus::Unknown);
    assert_eq!(acted.outcomes[0].reason, Some(Reason::TimedOut));
    assert_eq!(acted.row, "Tried an action in Notes: result unknown");
    assert_eq!(rig.acts_received(), 1);

    // The app quit underneath it.
    let look = rig.look("chat").await.unwrap();
    let (acted, ()) = tokio::join!(act(&rig, &look, vec![press("e1")]), async {
        rig.until_acts(2).await;
        rig.helper.event(FromHelper::TargetChanged {
            chat_id: "chat".into(),
            grant_id: rig.grant_id("chat"),
            change: TargetChange::Quit,
        });
    });
    assert_eq!(acted.unwrap().outcomes, [unknown(Reason::NoWindow)]);

    // The helper died, and the next one never hears of it.
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    let look = rig.look("chat").await.unwrap();
    let (acted, ()) = tokio::join!(act(&rig, &look, vec![press("e1")]), async {
        rig.until_acts(3).await;
        rig.helper.kill();
    });
    assert_eq!(
        acted.unwrap().outcomes[0].reason,
        Some(Reason::Disconnected)
    );
    rig.restart_helper();
    rig.until("other", |s| *s == ComputerState::Ready).await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    assert_eq!(rig.acts_received(), 0);
}

#[tokio::test]
async fn what_the_person_did_during_a_call_leaves_nothing_to_act_on() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    let session = rig.computer.session_of("chat").unwrap();
    let look = || Look::of(&crate::fake::window("o1"), 0);

    // The takeover arrives between the helper's reply and the look's storing.
    let running = session.begin().unwrap();
    session.interrupt();
    assert_eq!(running.keep(look()), Err(ComputerError::PersonTookOver));
    assert!(session.look.lock().unwrap().is_none());
    drop(running);

    let running = session.begin().unwrap();
    running.keep(look()).unwrap();
    session.interrupt();
    assert!(session.look.lock().unwrap().is_none());
}

#[tokio::test]
async fn actions_the_helper_reports_as_failed_did_not_happen() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    rig.helper.script(|message| match message {
        ToHelper::Act { id, .. } => Some(FromHelper::Failed {
            id: *id,
            reason: Reason::WindowChanged,
        }),
        other => agreeable(other),
    });
    let look = rig.look("chat").await.unwrap();
    let acted = act(&rig, &look, vec![press("e1"); 2]).await.unwrap();
    let expected = [OutcomeStatus::Refused, OutcomeStatus::Cancelled];
    assert_eq!(statuses(&acted), expected);
    assert_eq!(acted.outcomes[0].reason, Some(Reason::WindowChanged));
}
