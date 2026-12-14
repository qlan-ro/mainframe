//! A prompt the CLI holds in its own queue, taken back: a withdrawal carries
//! what the queue last held, an edit included; a Remove carries nothing.

use super::*;
use crate::message_cache::{PromptPhase, PromptWatch};

async fn held(mgr: &ChatManager, text: &str) -> (String, PromptWatch) {
    let submission = PromptSubmission {
        text: text.to_owned(),
        attachment_ids: Some(vec!["att-1".to_owned()]),
        command: None,
        route: PromptRoute::Hold,
        message_id: None,
    };
    match mgr.submit_prompt("c1", submission).await.unwrap() {
        PromptAdmission::Held(id, watch) => (id, watch),
        PromptAdmission::Inserted(id) => panic!("{id} was inserted, not held"),
    }
}

#[tokio::test]
async fn a_withdrawn_cli_queued_prompt_carries_its_edit_and_a_removed_one_nothing() {
    let mgr = ChatManager::new(FakeDeps::arc());
    let session = RecSession::new("c1", true, true);
    seed_active(&mgr, "c1", working_chat("c1", Some("t"), true), session);
    let (withdrawn, withdrawn_watch) = held(&mgr, "original").await;
    let (removed, removed_watch) = held(&mgr, "remove me").await;

    mgr.edit_queued_message("c1", &withdrawn, "edited elsewhere")
        .await
        .unwrap();
    mgr.withdraw_prompt("c1", &withdrawn).await.unwrap();
    assert!(mgr.cancel_queued_message("c1", &removed).await.unwrap());

    let PromptPhase::Withdrawn(queued) = withdrawn_watch.settled().await else {
        panic!("the withdrawal carries the queued prompt");
    };
    assert_eq!(queued.message_id, withdrawn);
    assert_eq!(queued.content, "edited elsewhere");
    assert_eq!(queued.attachment_ids, Some(vec!["att-1".to_owned()]));
    assert_eq!(removed_watch.settled().await, PromptPhase::Removed);
    assert!(mgr.get_queued_for_chat("c1").is_empty());
}
