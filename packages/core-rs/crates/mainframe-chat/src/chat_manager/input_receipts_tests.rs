use super::*;
use crate::chat_manager::idle_compaction_tests::fixture;
use crate::chat_manager::idle_test_session::IdleTestSession;
use crate::chat_manager::maintenance_queue_payload::tests::{reviewer, task};
use crate::chat_manager::maintenance_queue_quiescence::tests::{claude, codex, sent};
use mainframe_types::project_bots::TurnInstructions;

const RESULT: &str = "<mainframe-task-result task=\"task\" chat=\"child\" status=\"completed\">\nDone\n</mainframe-task-result>";

fn working(manager: &ChatManager) {
    let active = manager.shared.active("c").unwrap();
    active.lock_recover().chat.process_state = Some(Some(ProcessState::Working));
}

fn claude_steering() -> IdleTestSession {
    let mut session = claude();
    session.can_steer = true;
    session.replay_ack = true;
    session
}

fn sink(session: &IdleTestSession) -> Arc<dyn mainframe_adapter_api::SessionSink> {
    session.sink.lock_recover().as_ref().unwrap().clone()
}

#[tokio::test]
async fn task_and_typed_steers_use_distinct_adapter_methods() {
    let (manager, _, session) = fixture(claude_steering()).await;
    working(&manager);
    manager.steer_task_input("c", RESULT, "in-1").await.unwrap();
    assert!(session.steered.lock_recover().is_empty());
    manager.steer_message("c", RESULT).await.unwrap();
    assert_eq!(session.steered.lock_recover().as_slice(), [RESULT]);
    assert_eq!(
        session.task_results_steered.lock_recover().as_slice(),
        [RESULT]
    );
}

#[tokio::test]
async fn claude_task_steer_settles_on_the_replay_of_its_input() {
    let (manager, _, session) = fixture(claude_steering()).await;
    working(&manager);
    let handoff = manager.steer_task_input("c", RESULT, "in-1").await.unwrap();
    assert_eq!(handoff, SteerHandoff::AwaitingReceipt);
    assert_eq!(
        session.task_results_steered.lock_recover().as_slice(),
        [RESULT]
    );
    // Stdin took the line; the CLI has not read it.
    assert_eq!(manager.steer_receipt("c", "in-1"), InputReceipt::Pending);

    sink(&session).on_queued_processed("in-1");
    assert_eq!(manager.steer_receipt("c", "in-1"), InputReceipt::Consumed);
    // Read once: a settled receipt is not reported again.
    assert_eq!(manager.steer_receipt("c", "in-1"), InputReceipt::Lost);
}

#[tokio::test]
async fn claude_task_steer_is_lost_when_the_subprocess_exits_before_its_receipt() {
    let (manager, _, session) = fixture(claude_steering()).await;
    working(&manager);
    let handoff = manager.steer_task_input("c", RESULT, "in-1").await.unwrap();
    assert_eq!(handoff, SteerHandoff::AwaitingReceipt);

    sink(&session).on_exit(Some(1));
    assert_eq!(manager.steer_receipt("c", "in-1"), InputReceipt::Lost);
    // A replay that never came cannot settle it later either.
    sink(&session).on_queued_processed("in-1");
    assert_eq!(manager.steer_receipt("c", "in-1"), InputReceipt::Lost);
}

#[tokio::test]
async fn codex_task_steer_settles_on_the_providers_answer() {
    let (manager, _, session) = fixture(codex()).await;
    working(&manager);
    let handoff = manager.steer_task_input("c", RESULT, "in-1").await.unwrap();
    assert_eq!(handoff, SteerHandoff::Consumed);
    assert_eq!(
        session.task_results_steered.lock_recover().as_slice(),
        [RESULT]
    );
    assert!(manager.shared.input_receipts.is_empty());
}

#[tokio::test]
async fn refused_task_steer_leaves_no_receipt_behind() {
    let (manager, _, session) = fixture(claude_steering()).await;
    // Idle: no turn to steer into.
    assert!(matches!(
        manager.steer_task_input("c", RESULT, "in-1").await,
        Err(SendError::NoActiveTurn(_))
    ));
    assert!(session.steered.lock_recover().is_empty());
    assert!(manager.shared.input_receipts.is_empty());
}

#[tokio::test]
async fn a_result_leaves_out_stored_project_instructions_the_team_replaced() {
    for linked in [false, true] {
        let bot = TurnInstructions {
            project: "Old local rule.".into(),
            linked,
            ..reviewer()
        };
        let (manager, deps, queued) = fixture(claude()).await;
        *deps.store.bot.lock_recover() = Some(Ok(bot.clone()));
        manager
            .enqueue_task_result("c", "result", "Review", &task())
            .await
            .unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();

        let (manager, deps, steered) = fixture(claude_steering()).await;
        *deps.store.bot.lock_recover() = Some(Ok(bot));
        working(&manager);
        manager.steer_task_input("c", RESULT, "in-1").await.unwrap();

        let steered = steered.task_results_steered.lock_recover().clone();
        let texts = [sent(&queued), steered].concat();
        assert_eq!(texts.len(), 2, "linked: {linked}");
        for text in texts {
            assert!(text.contains("Review designs."), "{text}");
            assert_eq!(text.contains("Old local rule."), !linked, "{text}");
        }
    }
}

fn user(id: &str, text: &str, metadata: Option<serde_json::Value>) -> ChatMessage {
    serde_json::from_value(serde_json::json!({
        "id": id,
        "chatId": "c",
        "type": "user",
        "timestamp": "2026-01-01T00:00:00Z",
        "content": [{"type": "text", "text": text}],
        "metadata": metadata,
    }))
    .unwrap()
}

#[test]
fn provider_history_receipt_matches_the_input_or_complete_result() {
    let holds_input = |message: &ChatMessage, id: &str, body: &str| {
        super::holds_input(message, id, |text| !body.is_empty() && text == body)
    };
    // Claude records a steer read mid-turn as a queued command naming its uuid.
    let queued = user(
        "q1",
        "anything",
        Some(serde_json::json!({"steered": true, "providerInputUuid": "in-1"})),
    );
    assert!(holds_input(&queued, "in-1", RESULT));
    assert!(!holds_input(&queued, "in-2", ""));
    // A prompt the provider recorded under the input's own id.
    assert!(holds_input(&user("in-1", "x", None), "in-1", ""));
    // Codex records the steered text.
    assert!(holds_input(&user("u1", RESULT, None), "in-9", RESULT));
    assert!(!holds_input(&user("u1", "unrelated", None), "in-9", RESULT));
    for quote in [
        format!("{RESULT} can you explain?"),
        format!("example: {RESULT}"),
        RESULT
            .replace("Done", RESULT)
            .replacen("task=\"task\"", "task=\"other\"", 1),
    ] {
        assert!(!holds_input(&user("quoted", &quote, None), "in-9", RESULT));
    }
    let pasted = user(
        "paste",
        RESULT,
        Some(serde_json::json!({"providerInputUuid":"different"})),
    );
    assert!(!holds_input(&pasted, "in-9", RESULT));
    // An assistant quoting the marker is no receipt.
    let mut quoted = user("a1", RESULT, None);
    quoted.r#type = ChatMessageType::Assistant;
    assert!(!holds_input(&quoted, "in-9", RESULT));
}
