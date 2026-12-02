#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

mod support;

use std::sync::Arc;

use mainframe_adapter_api::AdapterSession;
use mainframe_adapter_mock::{ReplaySession, parse_fixture};
use mainframe_types::adapter::{ControlResponse, SessionOptions};
use mainframe_types::chat::{MessageContent, MessageContentNode};
use support::{RecordingSink, options};

#[tokio::test(start_paused = true)]
async fn replays_sink_calls_and_ignores_a_late_permission_response() {
    let events = parse_fixture(include_str!("fixtures/replay.ndjson")).unwrap();
    let session = ReplaySession::new(options("/tmp/mf-e2e-current"), events);
    let sink = Arc::new(RecordingSink::default());

    session.spawn(None, Some(sink.clone())).await.unwrap();
    session
        .send_message("hello".to_string(), Vec::new(), None)
        .await
        .unwrap();
    sink.wait_for_calls(4).await;

    assert_eq!(
        sink.calls(),
        ["init:recorded-session", "message", "message", "tool-result"]
    );

    // A `respondToPermission` past the end of the fixture is silently ignored
    // (the real CLI drops a control response for a request it already
    // resolved) rather than reported as a desync — see
    // `turn::tests::a_permission_answer_past_the_end_of_the_fixture_is_ignored`
    // for the same contract at the `take_interaction` level. The sink's call
    // list is therefore unchanged, not appended with a "fixture exhausted" error.
    session
        .respond_to_permission(ControlResponse {
            request_id: "r1".to_string(),
            tool_use_id: "t1".to_string(),
            tool_name: None,
            behavior: mainframe_types::adapter::ControlBehavior::Deny,
            updated_input: None,
            question_answers: None,
            updated_permissions: None,
            message: None,
            execution_mode: None,
            clear_context: None,
            scope: None,
        })
        .await
        .unwrap();

    assert_eq!(
        sink.calls(),
        ["init:recorded-session", "message", "message", "tool-result"]
    );
}

#[tokio::test]
async fn load_history_remaps_recorded_project_paths() {
    let events = parse_fixture(include_str!("fixtures/replay.ndjson")).unwrap();
    let project_path = "/tmp/mf-e2e-current".to_string();
    let session = ReplaySession::new(options(&project_path), events);

    let history = session.load_history().await.unwrap();
    let input = history
        .iter()
        .flat_map(|m| m.content.iter())
        .find_map(|c| match c {
            MessageContent::Node(MessageContentNode::ToolUse { input, .. }) => Some(input),
            _ => None,
        })
        .expect("expected a tool-use history block");

    assert_eq!(
        input.get("file_path").and_then(serde_json::Value::as_str),
        Some("/tmp/mf-e2e-current/src/main.ts")
    );
}

#[tokio::test]
async fn load_history_lists_recorded_prompts_as_user_messages() {
    use mainframe_types::chat::ChatMessageType;
    let events = parse_fixture(include_str!("fixtures/replay.ndjson")).unwrap();
    let session = ReplaySession::new(options("/tmp/p"), events);

    let history = session.load_history().await.unwrap();
    assert_eq!(history[0].r#type, ChatMessageType::User);
    assert_eq!(history[0].id, "mock-history-0");
}

/// An unsent from-message fork replays its parent's recording only up to the
/// cut message (the mock pins the cut id in `last_turn_id`).
#[tokio::test]
async fn an_unsent_forks_history_stops_before_the_cut_message() {
    let events = parse_fixture(include_str!("fixtures/replay.ndjson")).unwrap();
    let fork_options = SessionOptions {
        fork_source: Some(mainframe_types::adapter::ForkSource {
            source_session_id: "recorded-session".to_string(),
            resume_path: None,
            last_turn_id: Some("mock-history-3".to_string()),
        }),
        ..options("/tmp/p")
    };
    let session = ReplaySession::new(fork_options, events);

    let history = session.load_history().await.unwrap();
    let ids: Vec<&str> = history.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(ids, ["mock-history-0", "mock-history-2"]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn preserves_fixture_order_when_delays_hit_the_cap() {
    let mut lines = vec![
        serde_json::json!({
            "dir": "in",
            "method": "sendMessage",
            "args": [],
            "delayMs": 0
        })
        .to_string(),
    ];
    for index in 0..8 {
        lines.push(
            serde_json::json!({
                "dir": "out",
                "method": "onPlanFile",
                "args": [index.to_string()],
                "delayMs": 1_000 + index
            })
            .to_string(),
        );
    }
    let session = ReplaySession::new(
        options("/tmp/project"),
        parse_fixture(&lines.join("\n")).unwrap(),
    );
    let gate = Arc::new(std::sync::Barrier::new(2));
    let sink = Arc::new(RecordingSink::with_plan_gate(gate.clone()));
    session.spawn(None, Some(sink.clone())).await.unwrap();

    session
        .send_message(String::new(), Vec::new(), None)
        .await
        .unwrap();
    tokio::task::spawn_blocking(move || {
        gate.wait();
        gate.wait();
    })
    .await
    .unwrap();
    sink.wait_for_calls(8).await;

    assert_eq!(
        sink.calls(),
        (0..8)
            .map(|index| format!("plan:{index}"))
            .collect::<Vec<_>>()
    );
}
