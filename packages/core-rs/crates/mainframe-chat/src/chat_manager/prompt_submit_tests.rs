use super::*;
use crate::chat_manager::idle_compaction_tests::fixture;
use crate::chat_manager::idle_test_session::IdleTestSession;
use crate::chat_manager::maintenance_queue::wait_tests::finish_turn;
use crate::chat_surface::ChatSurfaceEvent;
use mainframe_adapter_api::adapter::InputQuiescence;
use std::sync::atomic::Ordering;
use std::time::Duration;

pub(in crate::chat_manager) fn prompt(
    text: &str,
    route: PromptRoute,
    id: Option<&str>,
) -> PromptSubmission {
    PromptSubmission {
        text: text.to_owned(),
        content: vec![LeafContent::Text {
            text: text.to_owned(),
            parent_tool_use_id: None,
        }],
        attachment_ids: None,
        invocation: None,
        route,
        message_id: id.map(str::to_owned),
        turn_context: None,
        read_only: false,
    }
}

pub(in crate::chat_manager) fn phase(manager: &ChatManager, id: &str) -> Option<PromptPhase> {
    manager.shared.messages.lock_recover().prompt_phase("c", id)
}

pub(super) async fn settle(watch: PromptWatch) -> PromptPhase {
    let settled = tokio::time::timeout(Duration::from_secs(2), watch.settled());
    settled.await.expect("the prompt settles")
}

pub(super) fn held(admission: PromptAdmission) -> (String, PromptWatch) {
    match admission {
        PromptAdmission::Held(id, watch) => (id, watch),
        PromptAdmission::Inserted(id) => panic!("{id} was inserted, not held"),
    }
}

pub(super) fn codex() -> IdleTestSession {
    let mut session = IdleTestSession::new();
    session.inner.adapter = Some("codex".into());
    session
}

/// A busy chat: its first prompt's turn is still running.
pub(super) async fn busy(session: IdleTestSession) -> (Arc<ChatManager>, Arc<IdleTestSession>) {
    let (manager, _deps, session) = fixture(session).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .send_message("c", "initial", None, None)
        .await
        .unwrap();
    (manager, session)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_send_stays_out_of_the_transcript_until_its_adapter_takes_it() {
    let (manager, _deps, session) = fixture(IdleTestSession::new()).await;
    session.hold_send.store(true, Ordering::SeqCst);
    let worker = {
        let manager = manager.clone();
        let submission = prompt("hello", PromptRoute::Hold, Some("m1"));
        tokio::spawn(async move { manager.submit_prompt("c", submission).await.is_ok() })
    };
    session.send_started.notified().await;
    assert_eq!(phase(&manager, "m1"), Some(PromptPhase::Held));
    worker.abort();

    let (manager, _deps, session) = fixture(IdleTestSession::new()).await;
    let admission = manager.submit_prompt("c", prompt("hello", PromptRoute::Hold, Some("m1")));
    assert!(matches!(admission.await.unwrap(), PromptAdmission::Inserted(id) if id == "m1"));
    assert_eq!(phase(&manager, "m1"), Some(PromptPhase::Inserted));
    assert_eq!(
        session.sent.lock_recover()[0],
        ("hello".into(), Some("m1".into()))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_send_is_never_inserted() {
    let (manager, _deps, session) = fixture(IdleTestSession::new()).await;
    *session.send_failure.lock_recover() = Some(AdapterError::DeliveryRejected("gone".into()));
    let watch = manager
        .shared
        .messages
        .lock_recover()
        .watch_prompt("c", "m1");
    let refused = manager
        .submit_prompt("c", prompt("hello", PromptRoute::Hold, Some("m1")))
        .await;
    assert!(refused.is_err_and(|error| error.never_delivered()));
    assert_eq!(settle(watch).await, PromptPhase::Removed);
    assert_eq!(phase(&manager, "m1"), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_mainframe_command_reaches_the_agent_under_its_message_id() {
    let (manager, _deps, session) = fixture(IdleTestSession::new()).await;
    let mut submission = prompt("/review", PromptRoute::Steer, Some("m1"));
    submission.invocation = Some(Invocation::Builtin(CommandMeta {
        name: "review".into(),
        args: Some("the diff".into()),
    }));
    let admission = manager.submit_prompt("c", submission).await.unwrap();
    assert!(matches!(admission, PromptAdmission::Inserted(id) if id == "m1"));
    assert_eq!(session.sent.lock_recover()[0].1.as_deref(), Some("m1"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_held_prompt_is_inserted_when_its_turn_comes() {
    let (manager, session) = busy(IdleTestSession::new()).await;
    let submission = prompt("next", PromptRoute::Hold, None);
    let (id, watch) = held(manager.submit_prompt("c", submission).await.unwrap());
    assert_eq!(watch.phase(), PromptPhase::Held);
    finish_turn(&session, false);
    assert_eq!(settle(watch).await, PromptPhase::Inserted);
    assert_eq!(session.sent.lock_recover()[1], ("next".into(), Some(id)));
}

#[tokio::test(flavor = "multi_thread")]
async fn removing_withdrawing_editing_or_ending_settles_held_prompts() {
    let (manager, session) = busy(IdleTestSession::new()).await;
    let submit = |text: &'static str| {
        let manager = manager.clone();
        async move {
            held(
                manager
                    .submit_prompt("c", prompt(text, PromptRoute::Hold, None))
                    .await
                    .unwrap(),
            )
        }
    };
    let (removed, removed_watch) = submit("remove").await;
    let (withdrawn, withdrawn_watch) = submit("withdraw").await;
    let (edited, edited_watch) = submit("edit").await;
    let (_, closed_watch) = submit("close").await;
    assert!(manager.cancel_queued_message("c", &removed).await.unwrap());
    assert_eq!(settle(removed_watch).await, PromptPhase::Removed);
    manager
        .edit_queued_message("c", &withdrawn, "withdraw, edited", None)
        .await
        .unwrap();
    manager.withdraw_prompt("c", &withdrawn).await.unwrap();
    let PromptPhase::Withdrawn(queued) = settle(withdrawn_watch).await else {
        panic!("the withdrawal carries the queued prompt");
    };
    assert_eq!(
        (queued.message_id.as_str(), queued.content.as_str()),
        (withdrawn.as_str(), "withdraw, edited")
    );
    manager
        .edit_queued_message("c", &edited, "edited", None)
        .await
        .unwrap();
    finish_turn(&session, false);
    assert_eq!(settle(edited_watch).await, PromptPhase::Inserted);
    assert_eq!(
        session.sent.lock_recover()[1],
        ("edited".into(), Some(edited))
    );
    let ended = ChatSurfaceEvent::ChatEnded {
        chat_id: "c".into(),
    };
    manager.event_handler.notify_chat_surface(ended);
    assert_eq!(settle(closed_watch).await, PromptPhase::Closed);
}

#[tokio::test(flavor = "multi_thread")]
async fn steer_only_needs_a_running_turn_and_steer_starts_one() {
    let (manager, _deps, session) = fixture(codex()).await;
    let refused = manager
        .submit_prompt("c", prompt("now", PromptRoute::SteerOnly, Some("m1")))
        .await;
    assert!(matches!(refused, Err(SendError::NoActiveTurn(_))));
    assert_eq!(phase(&manager, "m1"), None);
    let started = manager.submit_prompt("c", prompt("start", PromptRoute::Steer, None));
    assert!(matches!(
        started.await.unwrap(),
        PromptAdmission::Inserted(_)
    ));
    let steered = manager.submit_prompt("c", prompt("join", PromptRoute::SteerOnly, None));
    assert!(matches!(
        steered.await.unwrap(),
        PromptAdmission::Inserted(_)
    ));
    assert_eq!(*session.steered.lock_recover(), ["join"]);
    assert_eq!(session.sent.lock_recover().len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_steer_that_may_have_arrived_is_never_sent_again() {
    let rows = [
        (
            "unconfirmed",
            AdapterError::Message("timed out".into()),
            false,
        ),
        (
            "refused",
            AdapterError::DeliveryRejected("turn ended".into()),
            true,
        ),
    ];
    for (name, failure, resent) in rows {
        let (manager, session) = busy(codex()).await;
        *session.turn_quiescence.lock_recover() = InputQuiescence::Busy;
        *session.steer_failure.lock_recover() = Some(failure);
        let sent = manager
            .submit_prompt("c", prompt("join", PromptRoute::Steer, Some("m1")))
            .await;
        assert_eq!(sent.is_ok(), resent, "{name}");
        assert_eq!(
            phase(&manager, "m1"),
            resent.then_some(PromptPhase::Held),
            "{name}"
        );
        assert_eq!(session.sent.lock_recover().len(), 1, "{name}: sent twice");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn prompt_status_reads_where_a_message_stands() {
    let (manager, _session) = busy(IdleTestSession::new()).await;
    let submission = prompt("next", PromptRoute::Hold, Some("m2"));
    let (id, _watch) = held(manager.submit_prompt("c", submission).await.unwrap());
    let status = manager.prompt_status("c", &id).await.unwrap();
    assert!(matches!(status, Some(PromptAdmission::Held(held, _)) if held == "m2"));
    assert!(
        manager
            .prompt_status("c", "unknown")
            .await
            .unwrap()
            .is_none()
    );
    let first = manager.shared.messages.lock_recover().get("c").unwrap()[1]
        .id
        .clone();
    let status = manager.prompt_status("c", &first).await.unwrap();
    assert!(matches!(status, Some(PromptAdmission::Inserted(inserted)) if inserted == first));
}

fn typed(blocks: &[LeafContent]) -> PromptSubmission {
    let text = mainframe_types::content::prompt_text(blocks);
    let mut submission = prompt(&text, PromptRoute::Hold, None);
    submission.content = blocks.to_vec();
    submission
}

#[tokio::test(flavor = "multi_thread")]
async fn held_rows_keep_their_links_until_a_rewrite_replaces_them() {
    let leaf = |value| serde_json::from_value::<LeafContent>(value).unwrap();
    let uri = |name: &str| format!("file:///w/{name}");
    let link = |name: &str| {
        leaf(serde_json::json!({"type": "resource_link", "uri": uri(name), "name": name}))
    };
    let text = |text: &str| leaf(serde_json::json!({"type": "text", "text": text}));
    let leaves = |blocks: &[LeafContent]| -> Vec<MessageContent> {
        blocks.iter().cloned().map(MessageContent::Leaf).collect()
    };
    let shown = |manager: &ChatManager, id: &str| {
        let messages = manager.shared.messages.lock_recover().get("c").cloned();
        let found = messages.unwrap().into_iter().find(|m| m.id == id);
        found.unwrap().content
    };
    let (manager, session) = busy(IdleTestSession::new()).await;
    let kept = [text("Compare"), link("a.md"), text("with"), link("b.md")];
    let (kept_id, kept_watch) = held(manager.submit_prompt("c", typed(&kept)).await.unwrap());
    let old = [link("old.md")];
    let (edited, edited_watch) = held(manager.submit_prompt("c", typed(&old)).await.unwrap());
    assert_eq!(shown(&manager, &kept_id), leaves(&kept));
    let rows = manager.shared.deps.idle_queue_list("c").unwrap();
    assert_eq!(rows[0].message.content, leaves(&kept), "restart");

    manager
        .edit_queued_message("c", &edited, "rewritten", None)
        .await
        .unwrap();
    let rewritten = [text("rewritten")];
    assert_eq!(shown(&manager, &edited), leaves(&rewritten));
    finish_turn(&session, false);
    assert_eq!(settle(kept_watch).await, PromptPhase::Inserted);
    finish_turn(&session, false);
    assert_eq!(settle(edited_watch).await, PromptPhase::Inserted);
    assert_eq!(shown(&manager, &kept_id), leaves(&kept));
    assert_eq!(shown(&manager, &edited), leaves(&rewritten));
    let sent = session.sent.lock_recover().clone();
    let sent: Vec<&str> = sent[1..].iter().map(|(text, _)| text.as_str()).collect();
    let read = "Compare [a.md](file:///w/a.md) with [b.md](file:///w/b.md)";
    assert_eq!(sent, [read, "rewritten"]);
}
