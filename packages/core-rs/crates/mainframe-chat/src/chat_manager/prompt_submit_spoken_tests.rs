//! What the agent and the transcript get of a message the person spoke.

use super::context_tests::{busy, with_context};
use super::tests::{held, settle};
use super::*;
use crate::chat_manager::maintenance_queue::wait_tests::finish_turn;
use crate::message_cache::PromptPhase;
use mainframe_types::content::LeafContent;
use mainframe_types::turn_context::TurnContext;

const NOTE: &str = "<mainframe-spoken-message>";

fn spoken() -> TurnContext {
    TurnContext {
        spoken: true,
        ..TurnContext::default()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_agent_learns_that_a_queued_message_was_spoken_and_the_chat_shows_only_the_words() {
    let (manager, _deps, session) = busy().await;
    let submission = with_context(PromptRoute::Hold, spoken());
    let (id, watch) = held(manager.submit_prompt("c", submission).await.unwrap());
    finish_turn(&session, false);
    assert_eq!(settle(watch).await, PromptPhase::Inserted);
    let sent = session.sent.lock_recover()[1].0.clone();
    assert!(
        sent.starts_with(NOTE) && sent.ends_with("\n\nnext"),
        "{sent}"
    );

    let messages = manager.shared.messages.lock_recover();
    let cached = messages.get("c").unwrap();
    let shown = cached.iter().find(|message| message.id == id).unwrap();
    let [MessageContent::Leaf(LeafContent::Text { text, .. })] = shown.content.as_slice() else {
        panic!("{:?}", shown.content);
    };
    assert_eq!(text, "next");
}

/// Only the note is lost with a restart, and the words are worth sending without it.
#[tokio::test(flavor = "multi_thread")]
async fn a_queued_spoken_message_still_goes_out_after_a_restart() {
    let (manager, _deps, session) = busy().await;
    let submission = with_context(PromptRoute::Hold, spoken());
    let (_, watch) = held(manager.submit_prompt("c", submission).await.unwrap());
    manager.shared.queued_contexts.forget_chat("c");
    finish_turn(&session, false);
    assert_eq!(settle(watch).await, PromptPhase::Inserted);
    assert_eq!(session.sent.lock_recover()[1].0, "next");
}
