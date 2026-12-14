//! A held built-in typed with a resource link: the queued row and the
//! message keep the typed blocks, and its turn sends the built-in.

use super::tests::{busy, held, settle};
use super::*;
use crate::chat_manager::idle_test_session::IdleTestSession;
use crate::chat_manager::maintenance_queue::wait_tests::finish_turn;

fn launch_config_with_link() -> PromptSubmission {
    let leaf = |value| serde_json::from_value::<LeafContent>(value).unwrap();
    let content = vec![
        leaf(serde_json::json!({"type": "text", "text": "/launch-config for"})),
        leaf(
            serde_json::json!({"type": "resource_link", "uri": "file:///w/api.md", "name": "api.md"}),
        ),
    ];
    PromptSubmission {
        text: "/launch-config for [api.md](file:///w/api.md)".into(),
        content,
        attachment_ids: None,
        invocation: Some(Invocation::Builtin(CommandMeta {
            name: "launch-config".into(),
            args: Some("for [api.md](file:///w/api.md)".into()),
        })),
        route: PromptRoute::Hold,
        message_id: Some("m1".into()),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_held_built_in_keeps_its_typed_link_and_its_turn_sends_the_built_in() {
    let submission = launch_config_with_link();
    let typed: Vec<MessageContent> = (submission.content.iter().cloned())
        .map(MessageContent::Leaf)
        .collect();
    let (manager, session) = busy(IdleTestSession::new()).await;
    let (id, watch) = held(manager.submit_prompt("c", submission).await.unwrap());
    let rows = manager.shared.deps.idle_queue_list("c").unwrap();
    assert_eq!(rows[0].message.content, typed, "the queued row");

    finish_turn(&session, false);
    assert_eq!(settle(watch).await, PromptPhase::Inserted);
    let messages = manager.shared.messages.lock_recover().get("c").cloned();
    let shown = messages.unwrap().into_iter().find(|m| m.id == id).unwrap();
    assert_eq!(shown.content, typed, "the message");
    let (read, uuid) = session.sent.lock_recover()[1].clone();
    assert_eq!(uuid.as_deref(), Some("m1"));
    assert!(
        read.contains("<mainframe-command name=\"launch-config\"")
            && read.contains("The user added:\nfor [api.md](file:///w/api.md)"),
        "{read}"
    );
}
