//! A referenced file is never stored, so Mainframe's own queue never holds it.

use super::tests::{busy, prompt};
use super::*;
use crate::chat_manager::idle_test_session::IdleTestSession;
use mainframe_types::file_reference::FileReference;
use mainframe_types::turn_context::TurnContext;

#[tokio::test(flavor = "multi_thread")]
async fn a_prompt_with_a_file_reference_is_refused_rather_than_held() {
    let (manager, session) = busy(IdleTestSession::new()).await;
    let mut submission = prompt("Where is the typo?", PromptRoute::Hold, Some("m2"));
    submission.turn_context = Some(TurnContext {
        file_reference: Some(FileReference {
            name: "brief.md".into(),
            text: "Lauch on 20 January.".into(),
        }),
        ..TurnContext::default()
    });
    let Err(error) = manager.submit_prompt("c", submission).await else {
        panic!("a referenced prompt was held");
    };
    assert!(matches!(error, SendError::ReferenceNotHeld) && error.never_delivered());
    assert!(manager.prompt_status("c", "m2").await.unwrap().is_none());
    assert_eq!(session.sent.lock_recover().len(), 1);
}
