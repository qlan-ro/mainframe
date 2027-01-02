//! A child chat that works on a goal with its parent's approval.

use std::sync::{Arc, Mutex};

use mainframe_types::computer::ComputerMode::{SeeAndControl, SeeOnly};
use mainframe_types::settings::ComputerModel;

use super::*;
use crate::protocol::OutcomeStatus;
use crate::{Acted, Actor, GoalOver};

type Told = Arc<Mutex<Vec<GoalOver>>>;

const WORKER: Actor<'_> = Actor {
    chat_id: "chat",
    child: Some("child"),
};

async fn start() -> (Rig, Told) {
    let rig = Rig::start().await;
    let told = Told::default();
    let hears = Arc::clone(&told);
    rig.computer
        .on_goal_over(move |over| hears.lock().unwrap().push(over));
    rig.grant("chat", SeeAndControl).await;
    (rig, told)
}

fn lend(rig: &Rig, chat: &str, child: &str, mode: ComputerMode) -> Result<(), ComputerError> {
    let goal = rig.request("com.apple.Notes", chat, mode);
    rig.computer.lend(&goal, child)
}

async fn look(rig: &Rig, actor: Actor<'_>) -> Result<String, ComputerError> {
    let never = CancellationToken::new();
    let seen = rig.computer.observe(actor, false, 0, &never);
    Ok(soon(seen).await?.observation.observation_id)
}

async fn save(rig: &Rig, look: &str) -> Result<Acted, ComputerError> {
    let never = CancellationToken::new();
    let acts = vec![press("e1")];
    soon(rig.computer.act(WORKER, look, acts, false, &never)).await
}

#[tokio::test]
async fn only_the_child_with_the_goal_uses_the_approval_and_only_within_the_goal() {
    let (rig, told) = start().await;
    assert_eq!(look(&rig, WORKER).await, Err(ComputerError::NoGrant));
    assert_eq!(
        lend(&rig, "other", "child", SeeOnly),
        Err(ComputerError::NoGrant)
    );

    lend(&rig, "chat", "child", SeeOnly).unwrap();
    let seen = look(&rig, WORKER).await.unwrap();
    let refused = save(&rig, &seen).await.unwrap_err();
    assert_eq!(refused, ComputerError::SeeOnly);
    let own = Actor::from("child");
    assert_eq!(look(&rig, own).await, Err(ComputerError::NoGrant));

    lend(&rig, "chat", "next", SeeAndControl).unwrap();
    assert_eq!(look(&rig, WORKER).await, Err(ComputerError::NoGrant));
    assert_eq!(rig.questions_received().len(), 1);
    assert_eq!(*told.lock().unwrap(), []);
}

#[tokio::test]
async fn a_goal_never_gets_an_approval_for_another_app_or_other_receivers() {
    let (rig, _) = start().await;
    let named = rig.request("com.apple.Notes", "chat", SeeAndControl);
    let other = Provider::new("codex", "Codex");
    for goal in [
        rig.request("com.example.Other", "chat", SeeAndControl),
        AppRequest {
            provider: other.clone(),
            ..named.clone()
        },
        AppRequest {
            reports_to: Some(other),
            ..named.clone()
        },
    ] {
        assert!(!rig.computer.covers(&goal), "{goal:?}");
        let lent = rig.computer.lend(&goal, "child");
        assert_eq!(lent, Err(ComputerError::NoGrant), "{goal:?}");
    }
    assert_eq!(look(&rig, WORKER).await, Err(ComputerError::NoGrant));
    assert_eq!(rig.computer.lend(&named, "child"), Ok(()));
}

#[tokio::test]
async fn an_approval_to_look_is_not_lent_for_more() {
    let rig = Rig::start().await;
    rig.grant("chat", SeeOnly).await;
    let lent = lend(&rig, "chat", "child", SeeAndControl);
    assert_eq!(lent, Err(ComputerError::SeeOnly));
    assert_eq!(look(&rig, WORKER).await, Err(ComputerError::NoGrant));
}

#[tokio::test]
async fn a_stop_ends_the_goal_in_the_middle_of_an_action_and_nothing_follows() {
    let (rig, told) = start().await;
    lend(&rig, "chat", "child", SeeAndControl).unwrap();
    let seen = look(&rig, WORKER).await.unwrap();
    rig.helper.script(|message| match message {
        ToHelper::Act { .. } => None,
        other => crate::fake::agreeable(other),
    });
    let (acted, ()) = tokio::join!(save(&rig, &seen), async {
        rig.until_acts(1).await;
        rig.computer.stop("chat");
    });
    assert_eq!(acted.unwrap().outcomes[0].status, OutcomeStatus::Unknown);
    assert_eq!(look(&rig, WORKER).await, Err(ComputerError::NoGrant));
    let refused = save(&rig, &seen).await.unwrap_err();
    assert_eq!(refused, ComputerError::NoGrant);
    assert_eq!(rig.acts_received(), 1);
    let told = told.lock().unwrap();
    assert!(told.len() == 1 && told[0].child == "child" && told[0].cancelled);
}

#[tokio::test]
async fn a_takeover_ends_the_goal_but_not_the_approval() {
    let (rig, told) = start().await;
    lend(&rig, "chat", "child", SeeAndControl).unwrap();
    let seen = look(&rig, WORKER).await.unwrap();
    rig.person_takes_over("chat");
    rig.computer.check("chat").await;
    assert_eq!(save(&rig, &seen).await.unwrap_err(), ComputerError::NoGrant);
    assert_eq!(look(&rig, WORKER).await, Err(ComputerError::NoGrant));
    assert_eq!(rig.acts_received(), 0);
    {
        let told = told.lock().unwrap();
        assert!(told.len() == 1 && !told[0].cancelled, "{told:?}");
    }
    lend(&rig, "chat", "next", SeeAndControl).unwrap();
    assert_eq!(rig.questions_received().len(), 1);
}

#[tokio::test]
async fn a_chat_without_a_chosen_model_uses_its_own() {
    let rig = Rig::start().await;
    assert_eq!(rig.computer.model().await, None);
    let chosen = r#"{"adapterId":"codex","model":"quick","effort":"low"}"#;
    for (stored, model) in [(chosen, Some("quick")), ("{}", None), ("", None)] {
        let set = rig.settings.set("general", "computerUse.model", stored);
        set.await.unwrap();
        let read: Option<ComputerModel> = rig.computer.model().await;
        assert_eq!(read.as_ref().map(|m| m.model.as_str()), model);
    }
}
