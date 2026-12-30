//! A steered prompt keeps its id on reload through the app-server's echo
//! (#467). The daemon sends its own message id as `turn/steer`'s
//! `clientUserMessageId`; the app-server records it as the user item's
//! `clientId`, in the item it streams and in what `thread/turns/list` returns
//! later (verified on Codex 0.170.0). The fake app-server here echoes
//! whatever id the real `turn/steer` request carried, so the test covers the
//! daemon's request through to the reloaded prompt's id, with no id written
//! in by the test.
#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::common;

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::Duration;

use common::Recorder;
use mainframe_adapter_api::{AdapterError, AdapterSession};
use mainframe_adapter_codex::CodexSession;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_runtime::ResolvedPath;
use mainframe_types::adapter::{SessionOptions, SessionSpawnOptions};
use mainframe_types::chat::ChatMessageType;
use serde_json::{Value, json};

/// Answers the requests a send, a steer and a history read make. Each
/// `clientUserMessageId` is kept in a file beside the script, streamed back
/// as the user item's `clientId`, and served again by `thread/turns/list`, which
/// runs in a separate app-server process.
fn fake_app_server(dir: &Path) -> std::path::PathBuf {
    let script = format!(
        r#"#!/bin/sh
dir='{dir}'
while IFS= read -r line; do
  printf '%s\n' "$line" >> "$dir/capture.jsonl"
  method=$(printf '%s' "$line" | sed -n 's/.*"method":"\([^"]*\)".*/\1/p')
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  client=$(printf '%s' "$line" | sed -n 's/.*"clientUserMessageId":"\([^"]*\)".*/\1/p')
  case "$method" in
    initialize)
      printf '{{"id":%s,"result":{{"userAgent":"codex/0.170.0","codexHome":"/tmp/.codex"}}}}\n' "$id" ;;
    initialized) ;;
    thread/start|thread/resume)
      printf '{{"id":%s,"result":{{"thread":{{"id":"thread_1"}},"model":"gpt-5.5"}}}}\n' "$id" ;;
    turn/start)
      printf '%s' "$client" > "$dir/start-id"
      printf '{{"id":%s,"result":{{"turn":{{"id":"turn_1","status":"inProgress"}}}}}}\n' "$id"
      printf '{{"method":"turn/started","params":{{"threadId":"thread_1","turn":{{"id":"turn_1","items":[],"status":"inProgress"}}}}}}\n' ;;
    turn/steer)
      printf '%s' "$client" > "$dir/steer-id"
      printf '{{"id":%s,"result":{{"turnId":"turn_1"}}}}\n' "$id"
      printf '{{"method":"item/completed","params":{{"threadId":"thread_1","turnId":"turn_1","item":{{"type":"userMessage","id":"item_steer","clientId":"%s","content":[{{"type":"text","text":"also check the tests"}}]}}}}}}\n' "$client" ;;
    thread/turns/list)
      start=$(cat "$dir/start-id"); steer=$(cat "$dir/steer-id")
      printf '{{"id":%s,"result":{{"data":[{{"id":"turn_1","status":"completed","items":[{{"type":"userMessage","id":"item_start","clientId":"%s","content":[{{"type":"text","text":"fix the bug"}}]}},{{"type":"userMessage","id":"item_steer","clientId":"%s","content":[{{"type":"text","text":"also check the tests"}}]}},{{"type":"agentMessage","id":"msg_1","text":"Done."}}]}}],"nextCursor":null}}}}\n' "$id" "$start" "$steer" ;;
    *)
      if [ -n "$id" ]; then printf '{{"id":%s,"result":{{}}}}\n' "$id"; fi ;;
  esac
done
"#,
        dir = dir.display()
    );
    let fake = dir.join("codex");
    fs::write(&fake, script).unwrap();
    let mut perms = fs::metadata(&fake).unwrap().permissions();
    perms.set_mode(0o755);
    fs::set_permissions(&fake, perms).unwrap();
    fake
}

fn spawn_options(executable_path: String) -> SessionSpawnOptions {
    SessionSpawnOptions {
        model: Some("gpt-5.5".to_string()),
        permission_mode: None,
        plan_mode: None,
        executable_path: Some(executable_path),
        system_prompt: None,
        tuning: None,
        small_fast_model: None,
        default_model: None,
        no_persistence: None,
        orchestration_mcp: None,
        read_only: false,
    }
}

fn session_in(project: &std::path::Path) -> CodexSession {
    CodexSession::new(
        SessionOptions {
            codex_home: None,
            project_path: project.to_str().unwrap().to_string(),
            chat_id: Some("thread_1".to_string()),
            mainframe_chat_id: "chat-1".to_string(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        ResolvedPath::from_value("/usr/bin:/bin"),
        std::sync::Arc::new(BackgroundTaskTracker::new()),
    )
}

/// Steer as soon as the session has seen its turn start.
async fn steer_when_running(session: &CodexSession, uuid: &str) {
    let steer = async {
        loop {
            let sent = session
                .steer(
                    "also check the tests".to_string(),
                    Vec::new(),
                    Some(uuid.to_string()),
                )
                .await;
            match sent {
                Err(AdapterError::NoActiveTurn(_)) => tokio::task::yield_now().await,
                other => break other,
            }
        }
    };
    tokio::time::timeout(Duration::from_secs(10), steer)
        .await
        .expect("the turn starts")
        .expect("the steer is accepted");
}

/// A steer waits until the model has it, and never past the end of its turn.
#[test]
fn a_steer_is_read_with_its_own_echo_or_settles_with_its_turn() {
    let rec = Recorder::new();
    let mut state = CodexSessionState {
        thread_id: Some("thread_1".into()),
        current_turn_id: Some("turn_1".into()),
        unread_steers: vec!["first".into(), "second".into()],
        ..Default::default()
    };
    let mut notify = |method: &str, body: Value| {
        handle_notification(method, &body, &rec.sink(), &mut state);
        rec.0.lock().unwrap().read_prompts.clone()
    };
    let echo = |client: &str| {
        json!({"threadId": "thread_1", "turnId": "turn_1", "item": {
            "type": "userMessage", "id": client, "clientId": client, "content": []}})
    };
    assert!(notify("item/completed", echo("prompt-of-the-turn")).is_empty());
    assert_eq!(notify("item/completed", echo("second")), ["second"]);
    let end = json!({"threadId": "thread_1",
        "turn": {"id": "turn_1", "status": "interrupted", "items": []}});
    assert_eq!(notify("turn/completed", end.clone()), ["second", "first"]);
    assert_eq!(notify("turn/completed", end), ["second", "first"]);
}

#[tokio::test]
async fn a_steered_prompt_keeps_the_daemons_id_through_the_echo() {
    let bin = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let fake = fake_app_server(bin.path());
    let session = session_in(project.path());
    let rec = Recorder::new();
    session
        .spawn(
            Some(spawn_options(fake.to_str().unwrap().to_string())),
            Some(rec.sink()),
        )
        .await
        .unwrap();
    session.set_history_executable(fake.to_str().unwrap());
    session
        .send_message(
            "fix the bug".to_string(),
            Vec::new(),
            Some("daemon-prompt".into()),
        )
        .await
        .unwrap();
    steer_when_running(&session, "daemon-steer").await;
    let read = async {
        while rec.0.lock().unwrap().read_prompts.is_empty() {
            tokio::task::yield_now().await;
        }
    };
    tokio::time::timeout(Duration::from_secs(10), read)
        .await
        .expect("the echo says the steer was read");
    assert_eq!(rec.0.lock().unwrap().read_prompts, ["daemon-steer"]);

    let capture = fs::read_to_string(bin.path().join("capture.jsonl")).unwrap();
    let steer: Value = capture
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .find(|request| request["method"] == "turn/steer")
        .unwrap();
    assert_eq!(steer["params"]["clientUserMessageId"], "daemon-steer");

    let history = session.load_history().await.unwrap();
    let prompts: Vec<&str> = history
        .iter()
        .filter(|message| message.r#type == ChatMessageType::User)
        .map(|message| message.id.as_str())
        .collect();
    assert_eq!(prompts, ["daemon-prompt", "daemon-steer"]);
}
