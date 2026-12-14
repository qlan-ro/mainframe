#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

#[path = "support/model_session.rs"]
mod model_session;
#[expect(
    dead_code,
    reason = "This standalone target uses a subset of the shared helpers"
)]
mod support;

use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::SessionTuning;
use mainframe_types::chat_patch::ChatPatch;
use support::WsClient;

use model_session::{ModelSession, SESSION_ID};
use serde_json::{Value, json};

#[tokio::test]
async fn explicit_choice_survives_process_restart_and_runtime_resolution() {
    let fixture = ModelSession::new().await;
    assert_eq!(fixture.running_model().await, "claude-fable-5-1");
    assert_eq!(fixture.saved_model().await, "default");

    fixture.select("opus").await.unwrap();
    assert_eq!(fixture.saved_model().await, "opus");
    assert_eq!(fixture.running_model().await, "claude-opus-5-5");
    fixture.stop().await;
    assert_eq!(fixture.running_model().await, Value::Null);

    fixture.configure("claude-haiku-4-5");
    fixture.resume().await;
    assert_eq!(fixture.saved_model().await, "opus");
    assert_eq!(fixture.running_model().await, "claude-opus-5-5");
    let launches = fixture.session_launches();
    assert_eq!(launches.len(), 2);
    assert!(
        launches[0]
            .windows(2)
            .any(|pair| pair == ["--model", "claude-fable-5-1"])
    );
    assert!(
        launches[1]
            .windows(2)
            .any(|pair| pair == ["--model", "opus"])
    );
    assert!(
        launches[1]
            .windows(2)
            .any(|pair| pair == ["--resume", SESSION_ID])
    );
    fixture.stop().await;
}

#[tokio::test]
async fn returning_to_inheritance_tracks_cli_configuration_after_resume() {
    let fixture = ModelSession::new().await;
    fixture.select("opus").await.unwrap();
    fixture.select("default").await.unwrap();
    assert_eq!(fixture.saved_model().await, "default");
    assert_eq!(fixture.running_model().await, "claude-fable-5-1");
    fixture.stop().await;

    fixture.configure("claude-haiku-4-5");
    fixture.resume().await;
    assert_eq!(fixture.saved_model().await, "default");
    assert_eq!(fixture.running_model().await, "claude-haiku-4-5");
    let launches = fixture.session_launches();
    assert_eq!(launches.len(), 2);
    assert!(
        launches[1]
            .windows(2)
            .any(|pair| pair == ["--model", "claude-haiku-4-5"])
    );
    assert!(
        launches[1]
            .windows(2)
            .any(|pair| pair == ["--resume", SESSION_ID])
    );
    fixture.stop().await;
}

#[tokio::test]
async fn rejected_switch_preserves_saved_and_running_models() {
    let fixture = ModelSession::new().await;
    fixture.select("opus").await.unwrap();
    let error = fixture.select("rejected-model").await.unwrap_err();
    assert!(error.to_string().contains("Model unavailable"));
    assert_eq!(fixture.saved_model().await, "opus");
    assert_eq!(fixture.running_model().await, "claude-opus-5-5");
    fixture.stop().await;
    fixture.resume().await;
    assert_eq!(fixture.running_model().await, "claude-opus-5-5");
    assert_eq!(fixture.saved_model().await, "opus");
    fixture.stop().await;
}

#[tokio::test]
async fn unresolved_inheritance_cannot_silently_resume_the_transcript_model() {
    let fixture = ModelSession::new().await;
    fixture.stop().await;
    std::fs::remove_file(fixture.0.server.ctx.core.data_dir.join("configured-model")).unwrap();

    fixture.manager().start_chat(&fixture.0.chat_id).await;

    assert!(!fixture.manager().is_chat_running(&fixture.0.chat_id));
    assert_eq!(fixture.saved_model().await, "default");
    assert_eq!(fixture.running_model().await, Value::Null);
    assert_eq!(fixture.session_launches().len(), 1);
}

#[tokio::test]
async fn failed_inheritance_switch_keeps_the_explicit_selection() {
    let fixture = ModelSession::new().await;
    fixture.select("opus").await.unwrap();
    std::fs::remove_file(fixture.0.server.ctx.core.data_dir.join("configured-model")).unwrap();

    assert!(fixture.select("default").await.is_err());

    assert_eq!(fixture.saved_model().await, "opus");
    assert_eq!(fixture.running_model().await, "claude-opus-5-5");
    fixture.stop().await;
}

#[tokio::test]
async fn chat_override_wins_over_provider_settings_and_cli_configuration_on_resume() {
    let fixture = ModelSession::with_models(None, Some("opus")).await;
    assert_eq!(fixture.running_model().await, "claude-opus-5-5");

    fixture.select("claude-haiku-4-5").await.unwrap();
    assert_eq!(fixture.saved_model().await, "claude-haiku-4-5");
    assert_eq!(fixture.running_model().await, "claude-haiku-4-5");
    fixture.stop().await;
    fixture.provider_model("claude-sonnet-5").await;
    fixture.configure("claude-fable-5-1");

    fixture.resume().await;

    assert_eq!(fixture.saved_model().await, "claude-haiku-4-5");
    assert_eq!(fixture.running_model().await, "claude-haiku-4-5");
    fixture.stop().await;
}

#[tokio::test]
async fn ultracode_is_applied_and_reported_as_xhigh_over_the_chats_own_effort() {
    let fixture = ModelSession::cold(Some("opus"), None, "").await;
    let id = fixture.0.chat_id.clone();
    let patch = ChatPatch {
        tuning: SessionTuning {
            effort: Some(Some(EffortLevel::Low)),
            ultracode: Some(Some(true)),
            ..Default::default()
        },
        ..Default::default()
    };
    let core = &fixture.0.server.ctx.core;
    let saved = core.db.call(move |db| db.chats.update(&id, &patch)).await;
    saved.unwrap();
    fixture.resume().await;
    let sent = std::fs::read_to_string(core.data_dir.join("flag-settings.json")).unwrap();
    assert!(sent.contains(r#""effortLevel": "xhigh""#), "{sent}");
    let session = fixture.manager().get_session_for_chat(&fixture.0.chat_id);
    let effort = session.unwrap().effort();
    assert_eq!(effort.applied, Some(Some(EffortLevel::Xhigh)));
}

const QUESTION_HISTORY: &str = concat!(
    r#"{"type":"assistant","uuid":"fictional-question","timestamp":"2026-01-01T00:00:00Z","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_format","name":"AskUserQuestion","input":{"questions":[{"question":"Which format?","options":[{"label":"GIF"}]}]}}]}}"#,
    "\n",
);

#[tokio::test]
async fn question_history_without_a_reissue_does_not_restore_a_gate() {
    let fixture = ModelSession::cold(Some("default"), None, QUESTION_HISTORY).await;
    fixture.resume().await;
    let history = fixture.manager().get_messages(&fixture.0.chat_id).await;
    assert!(!history.is_empty());
    assert!(!fixture.manager().has_pending_permission(&fixture.0.chat_id));
    fixture.stop().await;
}

#[tokio::test]
async fn reissued_question_after_resume_persists_the_answer_sent_to_claude() {
    const CHILD: &str = "MF_QUESTION_RESTART_CHILD";
    if std::env::var_os(CHILD).is_some() {
        submit_reissued_question().await;
        return;
    }
    let data = tempfile::tempdir().unwrap();
    let status = std::process::Command::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            "reissued_question_after_resume_persists_the_answer_sent_to_claude",
        ])
        .env(CHILD, "1")
        .env("MAINFRAME_DATA_DIR", data.path())
        .status()
        .unwrap();
    assert!(status.success());
    let saved = std::fs::read(
        data.path()
            .join("claude-question-answers/toolu_format.json"),
    )
    .unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&saved).unwrap(),
        json!({"source": "structuredReply", "answers": {"Which format?": {"options": ["GIF"]}}})
    );
}

async fn submit_reissued_question() {
    let fixture = ModelSession::cold(Some("default"), None, QUESTION_HISTORY).await;
    let root = &fixture.0.server.ctx.core.data_dir;
    std::fs::write(root.join("question-request"), "after-restart").unwrap();
    fixture.resume().await;
    let mut ws = resume_question_client(&fixture).await;
    let gate = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let frame = ws.read_event().await;
            if frame["method"] == "session/request_permission" {
                break frame;
            }
        }
    })
    .await
    .unwrap();
    let request = &gate["params"]["_meta"]["_mainframe.dev"]["controlRequest"];
    assert_eq!(request["requestId"], "after-restart");
    assert_eq!(request["toolName"], "AskUserQuestion");
    let mut input = request["input"].clone();
    input["answers"] = json!({"Which format?": "GIF"});
    ws.send_json(&json!({
        "jsonrpc": "2.0", "id": gate["id"],
        "result": {
            "outcome": {"outcome": "selected", "optionId": "allow_once"},
            "_meta": {"_mainframe.dev": {"controlResponse": {
                "requestId": request["requestId"],
                "toolUseId": request["toolUseId"],
                "toolName": request["toolName"],
                "behavior": "allow",
                "updatedInput": input,
                "questionAnswers": {"Which format?": {"options": ["GIF"]}}
            }}}
        }
    }))
    .await;
    let reply = read_question_reply(&root.join("question-reply.json")).await;
    assert_eq!(reply["request_id"], "after-restart");
    assert_eq!(
        reply["response"]["updatedInput"]["answers"],
        serde_json::json!({"Which format?": "GIF"})
    );
    fixture.stop().await;
}

async fn resume_question_client(fixture: &ModelSession) -> WsClient {
    let mut ws = WsClient::connect(
        fixture.0.server.addr,
        &format!("/acp/{}", fixture.0.profile),
        None,
    )
    .await
    .unwrap();
    ws.send_json(&json!({
        "jsonrpc": "2.0", "id": 0, "method": "initialize",
        "params": {"protocolVersion": 2, "info": {"name": "question-test", "version": "1"}}
    }))
    .await;
    assert!(ws.read_event().await.get("result").is_some());
    ws.send_json(&json!({
        "jsonrpc": "2.0", "id": 1, "method": "session/resume",
        "params": {"sessionId": fixture.0.chat_id, "cwd": fixture.0.server.ctx.core.data_dir}
    }))
    .await;
    ws
}

async fn read_question_reply(path: &std::path::Path) -> Value {
    let mut reply = None;
    poll_until(
        Duration::from_secs(5),
        Duration::from_millis(10),
        async || {
            reply = std::fs::read(path)
                .ok()
                .and_then(|bytes| serde_json::from_slice(&bytes).ok());
            reply.is_some()
        },
    )
    .await
    .unwrap();
    reply.unwrap()
}
