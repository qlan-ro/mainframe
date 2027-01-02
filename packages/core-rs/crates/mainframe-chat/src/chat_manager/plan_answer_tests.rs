//! A plan that waits for the person, in chats with a queue and a stored state.
use super::idle_compaction_tests::fixture;
use super::idle_test_session::IdleTestSession;
use super::maintenance_queue_quiescence::tests::{claude, codex, sent, set};
use super::*;
use crate::permission_handler::PermissionError;
use crate::test_support::FakeDeps;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_types::adapter::{ControlRequest, ControlResponse};
use mainframe_types::sync::LockExt as _;
use serde_json::json;
use std::sync::atomic::Ordering;

fn plan_card() -> ControlRequest {
    serde_json::from_value(json!({
        "requestId": "r1", "toolName": "ExitPlanMode", "toolUseId": "t1",
        "input": {}, "suggestions": []
    }))
    .unwrap()
}

fn answer(card: &ControlRequest, behavior: &str, clear: bool) -> ControlResponse {
    serde_json::from_value(json!({
        "requestId": card.request_id, "toolName": "ExitPlanMode", "toolUseId": card.tool_use_id,
        "behavior": behavior, "updatedInput": { "plan": "1. Fix it" }, "clearContext": clear
    }))
    .unwrap()
}

fn remove_bot(deps: &FakeDeps) {
    let db = deps.store.idle_db.get().unwrap();
    db.call_blocking(|d| {
        d.connection().execute(
            "INSERT INTO project_bots(id,project_id,name,coordinator,instructions,delegation,chat_id,created_at,removed_at)
             VALUES ('b','p1','Scout',0,'','ask','c','','now')",
            [],
        )?;
        Ok(())
    })
    .unwrap();
}

/// Codex ends its turn with a plan, which it writes as a message.
fn finish_with_plan(session: &IdleTestSession) {
    let sink = session.sink.lock_recover().clone().unwrap();
    let mut state = CodexSessionState::default();
    let plan = json!({"type": "plan", "id": "plan-1", "text": "1. Fix it"});
    for (method, params) in [
        ("turn/started", json!({"turn": {"id": "turn"}})),
        ("item/completed", json!({"turnId": "turn", "item": plan})),
        (
            "turn/completed",
            json!({"turn": {"id": "turn", "status": "completed"}}),
        ),
    ] {
        handle_notification(method, &params, &sink, &mut state);
    }
}

#[tokio::test]
async fn a_plan_of_a_removed_bot_can_be_rejected_but_not_approved() {
    for clear in [true, false] {
        let (manager, deps, session) = fixture(claude()).await;
        let sink = session.sink.lock_recover().clone().unwrap();
        sink.on_permission(plan_card());
        remove_bot(&deps);

        let approval = answer(&plan_card(), "allow", clear);
        let refused = manager.respond_to_permission("c", approval).await;
        let refused = refused.unwrap_err();
        assert!(matches!(&refused, PermissionError::ReadOnly(why) if why.contains("was removed")));
        assert!(manager.has_pending_permission("c"));
        assert_eq!(session.inner.kill_count.load(Ordering::SeqCst), 0);

        let rejection = answer(&plan_card(), "deny", clear);
        manager.respond_to_permission("c", rejection).await.unwrap();
        assert!(!manager.has_pending_permission("c"));
    }
}

/// Codex reports a command it still runs only through its session. A message of a helper can
/// have the chat working again, and a turn that waits on its plan keeps the session busy.
#[tokio::test]
async fn a_command_only_the_session_knows_about_refuses_clearing() {
    for (state, terminal) in [
        (ProcessState::Idle, true),
        (ProcessState::Working, true),
        (ProcessState::Working, false),
    ] {
        let (manager, _deps, session) = fixture(codex()).await;
        let sink = session.sink.lock_recover().clone().unwrap();
        sink.on_permission(plan_card());
        let cell = manager.get_active("c").unwrap();
        cell.lock_recover().chat.process_state = Some(Some(state));
        set(&session, InputQuiescence::Busy);
        session.terminal.store(terminal, Ordering::SeqCst);
        session.lock_probe.watch(&cell);

        let approval = answer(&plan_card(), "allow", true);
        let answered = manager.respond_to_permission("c", approval).await;
        let refused = matches!(answered, Err(PermissionError::BackgroundWork(_)));
        assert_eq!(refused, terminal, "{state:?}: {answered:?}");
        assert!(session.lock_probe.take_asked_under_lock().is_empty());
    }
}

#[tokio::test(start_paused = true)]
async fn a_queued_prompt_waits_for_the_answer_to_a_finished_codex_plan() {
    let (manager, _deps, session) = fixture(codex()).await;
    manager
        .send_message("c", "plan it", None, None)
        .await
        .unwrap();
    let queued = manager.send_message_with_queue_id("c", "and the docs", None, None);
    queued.await.unwrap().expect("queued behind the turn");

    finish_with_plan(&session);
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["plan it"]);
    let card = manager.get_pending_permission("c").await.unwrap();
    assert_eq!(card.tool_name, "ExitPlanMode");

    let rejection = answer(&card, "deny", false);
    manager.respond_to_permission("c", rejection).await.unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["plan it", "and the docs"]);
}

#[tokio::test]
async fn a_finished_codex_plan_is_asked_again_when_codex_crashes() {
    for (ended, again) in [(None, true), (Some(false), false)] {
        let (manager, _deps, session) = fixture(codex()).await;
        finish_with_plan(&session);
        let first = manager.get_pending_permission("c").await.unwrap();
        let cell = manager.get_active("c").unwrap();
        let id = session.id().to_owned();
        cell.lock_recover().expected_exit = ended.map(|continues| (id, continues));

        let sink = session.sink.lock_recover().clone().unwrap();
        sink.on_exit(Some(1));

        let card = manager.get_pending_permission("c").await;
        assert_eq!(card.is_some(), again, "{ended:?}");
        if let Some(card) = card {
            assert_ne!(card.request_id, first.request_id);
            assert_eq!(card.input["plan"], "1. Fix it");
        }
    }
}

#[tokio::test]
async fn prompts_wait_on_when_the_approved_plan_goes_on_in_a_new_session() {
    for (continues, paused) in [(true, false), (false, true)] {
        let (manager, deps, session) = fixture(claude()).await;
        manager
            .send_message("c", "plan it", None, None)
            .await
            .unwrap();
        let queued = manager.send_message_with_queue_id("c", "and the docs", None, None);
        queued.await.unwrap().expect("queued behind the turn");
        let cell = manager.get_active("c").unwrap();
        cell.lock_recover().expected_exit = Some((session.id().to_owned(), continues));

        let sink = session.sink.lock_recover().clone().unwrap();
        sink.on_exit(None);

        let pause = deps.idle_queue_pause("c").unwrap();
        assert_eq!(pause.is_some(), paused, "goes on: {continues}");
    }
}
