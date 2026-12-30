//! The sender's private context reaches the provider with the turn, queued or
//! not, and is never stored; a turn that cannot carry it is refused.

use super::tests::{held, prompt, settle};
use super::*;
use crate::chat_manager::idle_compaction_tests::fixture;
use crate::chat_manager::idle_test_session::IdleTestSession;
use crate::chat_manager::maintenance_queue::wait_tests::finish_turn;
use crate::message_cache::PromptPhase;
use crate::test_support::FakeDeps;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};
use mainframe_types::command::ProviderCommand;
use mainframe_types::file_reference::FileReference;
use mainframe_types::project_bots::TurnInstructions;
use mainframe_types::turn_context::TurnContext;
use std::time::Duration;

fn private() -> TurnContext {
    TurnContext {
        project_memory: Some("Prefers tabs".into()),
        project_knowledge: Some(vec!["Ships on Fridays".into()]),
        ..TurnContext::default()
    }
}

pub(super) fn with_context(route: PromptRoute, context: TurnContext) -> PromptSubmission {
    let mut submission = prompt("next", route, None);
    submission.turn_context = Some(context);
    submission
}

/// A chat whose first turn is still running, with its fake store at hand.
pub(super) async fn busy() -> (Arc<ChatManager>, Arc<FakeDeps>, Arc<IdleTestSession>) {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .send_message("c", "initial", None, None)
        .await
        .unwrap();
    (manager, deps, session)
}

fn queued(manager: &ChatManager) -> QueuedInput {
    manager.shared.deps.idle_queue_list("c").unwrap().remove(0)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_queued_prompt_goes_out_with_its_context_and_the_queue_never_stores_it() {
    for (name, route) in [
        ("held", PromptRoute::Hold),
        ("steer fallback", PromptRoute::Steer),
    ] {
        let (manager, _deps, session) = busy().await;
        let submission = with_context(route, private());
        let (id, watch) = held(manager.submit_prompt("c", submission).await.unwrap());
        let row = queued(&manager);
        assert!(row.private_context, "{name}");
        let stored = serde_json::to_string(&row).unwrap();
        assert!(
            !stored.contains("Prefers tabs") && !stored.contains("Ships on Fridays"),
            "{name}"
        );
        finish_turn(&session, false);
        assert_eq!(settle(watch).await, PromptPhase::Inserted, "{name}");
        let (text, uuid) = session.sent.lock_recover()[1].clone();
        assert_eq!(uuid.as_deref(), Some(id.as_str()), "{name}");
        assert!(
            text.contains("Prefers tabs") && text.contains("Ships on Fridays"),
            "{name}"
        );
        assert!(text.ends_with("\n\nnext"), "{name}");
        assert_eq!(manager.shared.queued_contexts.len(), 0, "{name}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_follow_up_queued_in_a_consult_keeps_the_projects_rules() {
    let (manager, deps, session) = busy().await;
    *deps.store.bot.lock_recover() = Some(Ok(TurnInstructions {
        bot_name: "Finch".into(),
        consult: true,
        ..TurnInstructions::default()
    }));
    let submission = with_context(PromptRoute::Hold, private());
    let (_, watch) = held(manager.submit_prompt("c", submission).await.unwrap());
    assert!(queued(&manager).private_context);
    finish_turn(&session, false);
    assert_eq!(settle(watch).await, PromptPhase::Inserted);
    let sent = session.sent.lock_recover()[1].0.clone();
    assert!(
        sent.contains("Ships on Fridays") && !sent.contains("Prefers tabs"),
        "{sent}"
    );
}

/// The runtime runs `/name` only at the start of the message.
#[tokio::test(flavor = "multi_thread")]
async fn a_provider_command_goes_out_bare_and_other_text_keeps_its_context() {
    for (name, reads_slash, catalog, text, bare) in [
        ("listed", true, Some("compact"), "/compact now", true),
        ("no catalog yet", true, None, "/compact", true),
        ("not listed", true, Some("review"), "/compact", false),
        ("a path", true, None, "/etc/hosts is wrong", false),
        ("a lone slash", true, None, "/ compact", false),
        ("reads no commands", false, None, "/compact", false),
    ] {
        for running in [false, true] {
            let mut session = IdleTestSession::new();
            session.reads_slash = reads_slash;
            let (manager, _deps, session) = fixture(session).await;
            assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
            if running {
                let first = manager.send_message("c", "initial", None, None);
                first.await.unwrap();
            }
            if let Some(command) = catalog {
                let sink = session.sink.lock_recover().clone().unwrap();
                sink.on_available_commands(vec![ProviderCommand {
                    name: command.into(),
                    description: String::new(),
                    hint: None,
                }]);
            }
            let mut submission = prompt(text, PromptRoute::Hold, None);
            submission.turn_context = Some(private());
            let submitted = manager.submit_prompt("c", submission).await.unwrap();
            if running {
                let (_, watch) = held(submitted);
                finish_turn(&session, false);
                assert_eq!(settle(watch).await, PromptPhase::Inserted, "{name}");
            }
            let sent = session.sent.lock_recover().last().unwrap().0.clone();
            assert_eq!(sent == text, bare, "{name}, running {running}: {sent}");
            assert!(sent.ends_with(text), "{name}, running {running}: {sent}");
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_queued_prompt_whose_context_is_gone_is_refused_and_kept() {
    let (manager, _deps, session) = busy().await;
    let (id, _watch) = held(
        manager
            .submit_prompt("c", with_context(PromptRoute::Hold, private()))
            .await
            .unwrap(),
    );
    // What a daemon restart leaves: the row, without the context it needs.
    manager.shared.queued_contexts.forget_chat("c");
    let mut pending = queued(&manager);
    assert_eq!(
        manager
            .shared
            .restored_ref("c", &pending)
            .delivery
            .as_deref(),
        Some("context-lost")
    );
    pending.set_delivery(DeliveryState::Unconfirmed);
    assert_eq!(
        manager
            .shared
            .restored_ref("c", &pending)
            .delivery
            .as_deref(),
        Some("unconfirmed")
    );
    finish_turn(&session, false);
    tokio::time::timeout(Duration::from_secs(2), async {
        while manager.get_queued_for_chat("c")[0].delivery.is_none() {
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("the row is refused");
    assert_eq!(session.sent.lock_recover().len(), 1);
    let row = queued(&manager);
    assert_eq!(
        (row.message.id.as_str(), row.content.as_str()),
        (id.as_str(), "next")
    );
    let view = manager.get_queued_for_chat("c");
    assert_eq!(row.delivery, DeliveryState::Rejected);
    assert_eq!(view[0].delivery.as_deref(), Some("context-lost"));
    let restored = manager.shared.restored_ref("c", &row);
    assert_eq!(restored.delivery, view[0].delivery);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_prompt_with_context_is_refused_when_the_instructions_cannot_be_read() {
    for (name, busy_chat) in [("idle", false), ("busy", true)] {
        let (manager, deps, session) = if busy_chat {
            busy().await
        } else {
            fixture(IdleTestSession::new()).await
        };
        let before = session.sent.lock_recover().len();
        *deps.store.bot.lock_recover() = Some(Err("database locked".into()));
        let refused = manager
            .submit_prompt("c", with_context(PromptRoute::Hold, private()))
            .await;
        let Err(error) = refused else {
            panic!("{name}: a prompt went out without its context");
        };
        assert!(
            matches!(error, SendError::ContextUnavailable) && error.never_delivered(),
            "{name}"
        );
        assert_eq!(session.sent.lock_recover().len(), before, "{name}");
        assert!(
            manager.shared.deps.idle_queue_list("c").unwrap().is_empty(),
            "{name}"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_shared_session_refuses_a_file_reference() {
    for (name, running) in [("idle", false), ("busy", true)] {
        let (manager, deps, session) = if running {
            busy().await
        } else {
            fixture(IdleTestSession::new()).await
        };
        let before = session.sent.lock_recover().len();
        *deps.store.bot.lock_recover() = Some(Ok(TurnInstructions {
            bot_name: "Finch".into(),
            bot: "Review designs.".into(),
            shared: true,
            ..TurnInstructions::default()
        }));
        let context = TurnContext {
            file_reference: Some(FileReference {
                name: "brief.md".into(),
                text: "Launch on 20 January.".into(),
            }),
            ..TurnContext::default()
        };
        let mut submission = prompt("Where is the typo?", PromptRoute::Hold, Some("m1"));
        submission.turn_context = Some(context);
        let Err(error) = manager.submit_prompt("c", submission).await else {
            panic!("a shared session took a referenced file");
        };
        assert!(
            matches!(error, SendError::ReferenceNotShared) && error.never_delivered(),
            "{name}"
        );
        assert_eq!(session.sent.lock_recover().len(), before, "{name}");
        assert!(manager.prompt_status("c", "m1").await.unwrap().is_none());
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_queued_turn_cannot_drop_its_private_instructions_when_the_audience_changes() {
    let (manager, deps, session) = busy().await;
    let (_id, _watch) = held(
        manager
            .submit_prompt("c", with_context(PromptRoute::Hold, private()))
            .await
            .unwrap(),
    );
    *deps.store.bot.lock_recover() = Some(Ok(TurnInstructions {
        shared: true,
        ..TurnInstructions::default()
    }));
    finish_turn(&session, false);
    tokio::time::timeout(Duration::from_secs(2), async {
        while session.sent.lock_recover().len() == 1
            && !manager
                .get_queued_for_chat("c")
                .iter()
                .any(|row| row.delivery.is_some())
        {
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("dispatch settled");
    assert_eq!(session.sent.lock_recover().len(), 1);
    assert_eq!(queued(&manager).delivery, DeliveryState::Rejected);
}
