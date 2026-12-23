//! The window that comes back with the outcomes, and what the next actions may
//! refer to.

use super::actions::{act, unknown};
use super::*;
use crate::fake::{agreeable, window};
use crate::protocol::{FromHelper, Observation, Reason};

/// Answers every act with `view`, whatever happened.
fn show_after_acts(rig: &Rig, view: Result<Observation, Reason>) {
    rig.helper.script(move |message| match message {
        ToHelper::Act { id, .. } => Some(FromHelper::Acted {
            id: *id,
            outcomes: vec![unknown(Reason::NothingChanged)],
            observation: view.clone().ok(),
            no_view: view.clone().err(),
        }),
        other => agreeable(other),
    });
}

#[tokio::test]
async fn changes_build_on_the_look_the_actions_were_for() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    let look = rig.look("chat").await.unwrap();
    let mut changes = window("v1");
    changes.since = Some(look.clone());
    changes.removed = vec!["e1".into()];
    changes.elements.truncate(1);
    changes.elements[0].id = "e3".into();
    show_after_acts(&rig, Ok(changes.clone()));
    let acted = act(&rig, &look, vec![press("e1")]).await.unwrap();
    assert_eq!(acted.view, Ok(changes));
    // Gone, still there, and new.
    let gone = act(&rig, "v1", vec![press("e1")]).await.unwrap_err();
    assert_eq!(gone, ComputerError::UnknownElement);
    let both = vec![press("e2"), press("e3")];
    // These changes were to the look before, not to the view.
    let acted = act(&rig, "v1", both).await.unwrap();
    assert_eq!(acted.view, Err(Reason::Other));
    let again = act(&rig, "v1", vec![press("e2")]).await.unwrap_err();
    assert_eq!(again, ComputerError::StaleObservation);
}

#[tokio::test]
async fn actions_without_a_good_view_need_a_new_look() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeAndControl).await;
    let mut broken = window("v1");
    broken.elements[1].id = "e1".into();
    for (view, reason) in [
        (Err(Reason::NoWindow), Reason::NoWindow),
        (Ok(broken), Reason::Other),
    ] {
        show_after_acts(&rig, view);
        let look = rig.look("chat").await.unwrap();
        let acted = act(&rig, &look, vec![press("e1")]).await.unwrap();
        assert_eq!(acted.outcomes, [unknown(Reason::NothingChanged)]);
        assert_eq!(acted.view, Err(reason));
        let again = act(&rig, &look, vec![press("e1")]).await.unwrap_err();
        assert_eq!(again, ComputerError::StaleObservation);
    }
}
