//! The person confirms in the helper that Computer Use is on.

use super::*;
use crate::protocol::SwitchState;

fn switch_ids(rig: &Rig) -> Vec<String> {
    let received = rig.helper.received();
    let ids = received.iter().filter_map(|message| match message {
        ToHelper::Hello { switch_id, .. } => Some(switch_id.clone()),
        _ => None,
    });
    ids.collect()
}

#[tokio::test]
async fn each_time_it_is_switched_on_has_a_name_of_its_own() {
    let mut rig = Rig::start().await;
    let first = switch_ids(&rig);
    rig.restart_helper();
    rig.until("chat", |s| *s == ComputerState::HelperMissing)
        .await;
    rig.until("chat", |s| *s == ComputerState::Ready).await;
    assert_eq!(switch_ids(&rig), first);
    assert!(!first[0].is_empty());

    rig.switch("false").await;
    soon(rig.helper.wait_for(|m| *m == ToHelper::SwitchedOff)).await;
    rig.switch("true").await;
    rig.until("chat", |s| *s == ComputerState::Ready).await;
    let after = switch_ids(&rig);
    assert_eq!(after.len(), 2);
    assert_ne!(after[1], first[0]);
}

#[tokio::test]
async fn nothing_works_until_the_person_confirmed_it() {
    let rig = Rig::start().await;
    let state = SwitchState::Waiting;
    rig.helper.event(FromHelper::Switch { state });
    rig.until("chat", |s| *s == ComputerState::Unconfirmed)
        .await;
    let asked = rig.ask("chat", ComputerMode::SeeOnly, Duration::ZERO).await;
    assert_eq!(asked, Err(ComputerError::Unconfirmed));
    assert!(rig.questions_received().is_empty());

    let state = SwitchState::On;
    rig.helper.event(FromHelper::Switch { state });
    rig.until("chat", |s| *s == ComputerState::Ready).await;
    rig.grant("chat", ComputerMode::SeeOnly).await;
}

#[tokio::test]
async fn a_no_switches_the_setting_off() {
    let rig = Rig::start().await;
    let state = SwitchState::Refused;
    rig.helper.event(FromHelper::Switch { state });
    rig.until("chat", |s| *s == ComputerState::Off).await;
    let setting = rig.settings.get("general", "computerUse.enabled").await;
    assert_eq!(setting.unwrap(), None);
}
