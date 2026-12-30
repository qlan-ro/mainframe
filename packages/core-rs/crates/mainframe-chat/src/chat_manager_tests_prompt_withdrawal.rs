//! A prompt the CLI holds in its own queue, taken back: a withdrawal carries
//! what the queue last held, an edit included; a Remove carries nothing.

use super::*;
use crate::message_cache::{PromptPhase, PromptWatch};
use mainframe_types::sync::LockExt as _;

fn text(text: &str) -> LeafContent {
    LeafContent::Text {
        text: text.to_owned(),
        parent_tool_use_id: None,
    }
}

async fn held(mgr: &ChatManager, content: Vec<LeafContent>) -> (String, PromptWatch) {
    let submission = PromptSubmission {
        text: mainframe_types::content::prompt_text(&content),
        content,
        attachment_ids: Some(vec!["att-1".to_owned()]),
        invocation: None,
        route: PromptRoute::Hold,
        message_id: None,
        turn_context: None,
        read_only: false,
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
    let (withdrawn, withdrawn_watch) = held(&mgr, vec![text("original")]).await;
    let (removed, removed_watch) = held(&mgr, vec![text("remove me")]).await;

    mgr.edit_queued_message("c1", &withdrawn, "edited elsewhere", None)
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

#[tokio::test]
async fn a_cli_queued_prompt_shows_its_links_until_an_edit_replaces_them() {
    let mgr = ChatManager::new(FakeDeps::arc());
    let session = RecSession::new("c1", true, true);
    seed_active(&mgr, "c1", working_chat("c1", Some("t"), true), session);
    let link = LeafContent::ResourceLink {
        uri: "file:///w/notes.md".into(),
        name: "notes.md".into(),
        title: Some("Notes".into()),
        description: None,
        mime_type: None,
        size: None,
        parent_tool_use_id: None,
    };
    let typed = vec![text("Read"), link];
    let (id, _watch) = held(&mgr, typed.clone()).await;
    let shown = |mgr: &ChatManager| {
        let messages = mgr.shared.messages.lock_recover().get("c1").cloned();
        let message = messages.unwrap().into_iter().find(|m| m.id == id).unwrap();
        message.content
    };
    let leaves = |blocks: Vec<LeafContent>| blocks.into_iter().map(MessageContent::Leaf);
    assert_eq!(shown(&mgr), leaves(typed).collect::<Vec<_>>());
    assert_eq!(
        mgr.get_queued_for_chat("c1")[0].content,
        "Read [Notes](file:///w/notes.md)"
    );

    mgr.edit_queued_message("c1", &id, "Read the summary", None)
        .await
        .unwrap();
    assert_eq!(
        shown(&mgr),
        leaves(vec![text("Read the summary")]).collect::<Vec<_>>()
    );
}

#[tokio::test]
async fn an_edit_refused_by_a_restart_leaves_the_queued_prompt_in_place() {
    let mgr = ChatManager::new(FakeDeps::arc());
    let session = RecSession::new("c1", true, true);
    seed_active(&mgr, "c1", working_chat("c1", Some("t"), true), session);
    let (id, _watch) = held(&mgr, vec![text("original")]).await;

    mgr.hold_work(std::time::Duration::from_secs(30));
    let edited = mgr.edit_queued_message("c1", &id, "edited", None).await;
    assert!(matches!(edited, Err(SendError::Restarting)), "{edited:?}");
    assert_eq!(mgr.get_queued_for_chat("c1")[0].content, "original");
}
