//! A prompt's resource links reach every reader as `resource_link` blocks in
//! prompt order, live and on replay, under the message id the prompt is
//! answered with, also when the prompt runs a command. Nothing a link names
//! is read.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;
use std::time::Duration;

use mainframe_types::skill::SkillInvocation;
use serde_json::{Value, json};
use support::WsClient;
use support::facade::{FacadeServer, activate, connect, read_until, request, spawn_facade_server};
use support::tool_timing_adapter::ToolTimingAdapter;

/// Every frame up to and including the reply to request `id`, then any
/// update `more` still waits for.
async fn frames_until(ws: &mut WsClient, id: i64, more: impl Fn(&[Value]) -> bool) -> Vec<Value> {
    let read = async {
        let mut frames: Vec<Value> = Vec::new();
        while !frames.iter().any(|f| f["id"] == json!(id)) || !more(&frames) {
            frames.push(ws.read_event().await);
        }
        frames
    };
    tokio::time::timeout(Duration::from_secs(10), read)
        .await
        .expect("the frames arrive")
}

fn user_messages<'a>(frames: &'a [Value], message_id: &Value) -> Vec<&'a Value> {
    frames
        .iter()
        .map(|frame| &frame["params"]["update"])
        .filter(|update| update["sessionUpdate"] == "user_message")
        .filter(|update| &update["messageId"] == message_id)
        .collect()
}

fn answer(frames: &[Value], id: i64) -> Value {
    let reply = frames.iter().find(|f| f["id"] == json!(id)).unwrap();
    reply["result"]["messageId"].clone()
}

async fn replay(facade: &FacadeServer, session: &Value) -> Vec<Value> {
    let (mut ws, _) = connect(facade, json!({})).await;
    let resume = json!({
        "jsonrpc": "2.0", "id": 1, "method": "session/resume",
        "params": { "sessionId": session, "cwd": facade.cwd(), "replayFrom": { "type": "start" } },
    });
    ws.send_json(&resume).await;
    frames_until(&mut ws, 1, |_| true).await
}

#[tokio::test]
async fn links_reach_live_and_replaying_readers_in_prompt_order() {
    let facade = spawn_facade_server(Arc::new(ToolTimingAdapter::default())).await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    activate(&mut ws, &facade, &facade.chat_id, 1).await;
    let outside = tempfile::tempdir().unwrap();
    let notes = outside.path().join("notes.md");
    std::fs::write(&notes, "SECRET-NOTES-BODY").unwrap();
    let blocks = json!([
        { "type": "text", "text": "Compare" },
        {
            "type": "resource_link", "uri": format!("file://{}", notes.display()),
            "name": "notes.md", "title": "Notes", "description": "Review notes",
            "mimeType": "text/markdown", "size": 17,
        },
        { "type": "text", "text": "with" },
        { "type": "resource_link", "uri": "https://example.com/spec", "name": "spec" },
    ]);
    ws.send_json(&json!({
        "jsonrpc": "2.0", "id": 2, "method": "session/prompt",
        "params": { "sessionId": facade.chat_id, "prompt": blocks },
    }))
    .await;
    let live = frames_until(&mut ws, 2, |frames| {
        frames
            .iter()
            .any(|f| f["params"]["update"]["sessionUpdate"] == "user_message")
    })
    .await;
    let message_id = answer(&live, 2);

    let shown = user_messages(&live, &message_id);
    assert!(!shown.is_empty(), "{live:#?}");
    assert!(
        shown.iter().all(|update| update["content"] == blocks),
        "{shown:#?}"
    );
    let replayed = replay(&facade, &json!(facade.chat_id)).await;
    let shown = user_messages(&replayed, &message_id);
    assert_eq!(shown.len(), 1, "one copy on replay: {replayed:#?}");
    assert_eq!(shown[0]["content"], blocks);
    let everything = json!([live, replayed]).to_string();
    assert!(!everything.contains("SECRET-NOTES-BODY"));
}

/// `typed` names a listed command and a link follows it.
async fn command_with_link(typed: &str) -> (Arc<ToolTimingAdapter>, Value, Vec<Value>, Vec<Value>) {
    let adapter = Arc::new(ToolTimingAdapter::default());
    adapter.shelf.put("review");
    adapter.shelf.select_by_path();
    let facade = spawn_facade_server(adapter.clone()).await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let params = json!({ "cwd": facade.cwd(), "mcpServers": [] });
    let session = request(&mut ws, 1, "session/new", params).await["result"]["sessionId"].clone();
    read_until(&mut ws, |f| {
        f["params"]["update"]["sessionUpdate"] == "available_commands_update"
    })
    .await;
    let link = json!({ "type": "resource_link", "uri": "file:///w/api.md", "name": "api.md" });
    let blocks = json!([{ "type": "text", "text": typed }, link]);
    ws.send_json(&json!({
        "jsonrpc": "2.0", "id": 2, "method": "session/prompt",
        "params": { "sessionId": session, "prompt": blocks },
    }))
    .await;
    let live = frames_until(&mut ws, 2, |frames| {
        frames
            .iter()
            .any(|f| f["params"]["update"]["sessionUpdate"] == "user_message")
    })
    .await;
    let replayed = replay(&facade, &session).await;
    (adapter, blocks, live, replayed)
}

#[tokio::test]
async fn a_command_keeps_its_links_for_every_reader_and_the_agent_reads_the_command() {
    let skill = SkillInvocation {
        name: "review".into(),
        path: "/skills/review/SKILL.md".into(),
    };
    let rows = [
        (
            "a built-in, expanded with the link in its input",
            "/launch-config for",
            "The user added:\nfor [api.md](file:///w/api.md)",
            None,
        ),
        (
            "a skill, as typed beside its selection",
            "/review",
            "/review [api.md](file:///w/api.md)",
            Some(skill),
        ),
    ];
    for (name, typed, read, selected) in rows {
        let (adapter, blocks, live, replayed) = command_with_link(typed).await;
        let message_id = answer(&live, 2);
        assert!(message_id.is_string(), "{name}: {live:#?}");
        let shown = user_messages(&live, &message_id);
        assert!(!shown.is_empty(), "{name}: {live:#?}");
        assert!(
            shown.iter().all(|u| u["content"] == blocks),
            "{name}: {shown:#?}"
        );
        let shown = user_messages(&replayed, &message_id);
        assert_eq!(shown.len(), 1, "{name}: one copy on replay");
        assert_eq!(shown[0]["content"], blocks, "{name}");
        let sent = adapter.sent();
        assert_eq!(sent.len(), 1, "{name}: {sent:?}");
        assert!(sent[0].0.contains(read), "{name}: {sent:?}");
        assert_eq!(sent[0].1, selected, "{name}");
    }
}
