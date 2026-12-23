//! A helper that breaks the protocol, hangs or answers late.

use super::*;
use crate::fake::{agreeable, window};
use crate::frame::MAX_FRAME;
use crate::protocol::{FromHelper, Observation, Private};

#[tokio::test]
async fn an_oversized_or_malformed_frame_ends_the_connection_and_the_grant() {
    let rig = Rig::start().await;
    let oversized = u32::try_from(MAX_FRAME + 1).unwrap().to_be_bytes().to_vec();
    let mut malformed = 9u32.to_be_bytes().to_vec();
    malformed.extend(b"{\"type\":1");
    for bytes in [oversized, malformed] {
        rig.grant("chat", ComputerMode::SeeOnly).await;
        rig.helper.raw(bytes);
        rig.until("chat", |s| *s == ComputerState::Disconnected)
            .await;
        rig.until("other", |s| *s == ComputerState::Ready).await;
    }
}

#[tokio::test]
async fn a_message_from_a_newer_helper_is_ignored() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeOnly).await;
    let body = br#"{"type":"somethingNew","x":1}"#;
    let mut frame = u32::try_from(body.len()).unwrap().to_be_bytes().to_vec();
    frame.extend(body);
    rig.helper.raw(frame);
    rig.look("chat").await.unwrap();
}

#[tokio::test]
async fn a_silent_helper_counts_as_gone() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeOnly).await;
    rig.helper.go_silent();
    rig.until("chat", |s| *s == ComputerState::Disconnected)
        .await;
}

#[tokio::test]
async fn an_unanswered_question_expires_and_an_unanswered_look_fails() {
    let timing = Timing {
        approval: Duration::from_millis(50),
        ..FAST
    };
    let rig = Rig::with(Arc::new(AcceptAnyPeer), "true", timing);
    rig.until("chat", |s| *s == ComputerState::Ready).await;
    rig.helper.script(|_| None);
    let long = Duration::from_secs(5);
    let expired = rig.ask("chat", ComputerMode::SeeOnly, long).await;
    assert_eq!(expired, Err(ComputerError::Expired));
    // The helper takes its panel down.
    soon(
        rig.helper
            .wait_for(|m| matches!(m, ToHelper::Release { .. })),
    )
    .await;

    // A late yes is no grant.
    rig.helper.event(FromHelper::Answer {
        id: 1,
        answer: crate::protocol::AppAnswer::Granted {
            grant_id: "late".into(),
            app: mainframe_types::computer::ComputerApp {
                name: "Notes".into(),
                bundle_id: "com.apple.Notes".into(),
            },
            mode: ComputerMode::SeeAndControl,
        },
    });
    assert_eq!(rig.look("chat").await, Err(ComputerError::NoGrant));

    rig.helper.script(agreeable);
    rig.grant("chat", ComputerMode::SeeOnly).await;
    rig.helper.script(|_| None);
    assert_eq!(rig.look("chat").await, Err(ComputerError::NotObserved));
}

#[tokio::test]
async fn an_observation_over_the_limits_is_not_passed_on() {
    let rig = Rig::start().await;
    rig.grant("chat", ComputerMode::SeeOnly).await;
    let broken: [fn(&mut Observation); 6] = [
        |o| o.image.width = 1_569,
        |o| o.image.mime_type = "image/svg+xml".into(),
        |o| o.image.data = Private("bm90IGEgcG5n".into()),
        |o| o.elements = vec![o.elements[0].clone(); 301],
        |o| o.elements[1].id = "e1".into(),
        |o| o.elements[0].label = Private("x".repeat(201)),
    ];
    for change in broken {
        rig.helper.script(move |message| match message {
            ToHelper::Observe { id, .. } => {
                let mut observation = window("o1");
                change(&mut observation);
                Some(FromHelper::Observed {
                    id: *id,
                    observation,
                })
            }
            other => agreeable(other),
        });
        assert_eq!(rig.look("chat").await, Err(ComputerError::NotObserved));
    }
}

#[test]
fn no_debug_output_holds_typed_text_or_the_screen() {
    let action = Action::SetText {
        element: "e2".into(),
        text: Private("hunter2".into()),
    };
    assert!(!format!("{action:?}").contains("hunter2"));
    let seen = format!("{:?}", window("o1"));
    assert!(!seen.contains(&crate::fake::image_base64()) && !seen.contains("Save"));
}
