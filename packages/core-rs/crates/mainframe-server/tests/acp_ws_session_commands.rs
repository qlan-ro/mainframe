//! Slash commands as a plain ACP client sees them: listed in setup replies,
//! then replaced in full on every connection where the session is active
//! whenever a source changes.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;

use mainframe_types::command::ProviderCommand;
use serde_json::{Value, json};
use support::WsClient;
use support::facade::{activate, connect, read_until, request, spawn_facade_server};
use support::tool_timing_adapter::ToolTimingAdapter;

fn names(list: &Value) -> Vec<&str> {
    let list = list.as_array().expect("a command list");
    list.iter()
        .map(|command| command["name"].as_str().unwrap())
        .collect()
}

async fn next_list(ws: &mut WsClient) -> Value {
    let frame = read_until(ws, |frame| {
        frame["params"]["update"]["sessionUpdate"] == "available_commands_update"
    })
    .await;
    frame["params"]["update"]["availableCommands"].clone()
}

#[tokio::test]
async fn setup_replies_list_the_commands_and_a_first_scan_adds_the_skills() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    adapter.shelf.put("review");
    let facade = spawn_facade_server(adapter.clone()).await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let params = json!({ "cwd": facade.cwd(), "mcpServers": [] });
    let created = request(&mut ws, 1, "session/new", params).await;
    let listed = &created["result"]["availableCommands"];
    assert_eq!(
        names(listed),
        ["launch-config"],
        "the reply never waits on a scan"
    );
    assert_eq!(listed[0]["input"]["type"], "text");
    assert_eq!(listed[0]["_meta"]["_mainframe.dev"]["source"], "mainframe");

    let scanned = next_list(&mut ws).await;
    assert_eq!(names(&scanned), ["launch-config", "review"]);
    assert_eq!(scanned[1]["_meta"]["_mainframe.dev"]["source"], "skill");
    assert_eq!(
        adapter.shelf.listed_at(),
        [facade.cwd()],
        "skills at the session's cwd"
    );

    let session = created["result"]["sessionId"].clone();
    let (mut other, _) = connect(&facade, json!({})).await;
    let params = json!({ "sessionId": session, "cwd": facade.cwd() });
    let resumed = request(&mut other, 1, "session/resume", params).await;
    assert_eq!(
        names(&resumed["result"]["availableCommands"]),
        ["launch-config", "review"]
    );
}

#[tokio::test]
async fn a_change_reaches_every_connection_where_the_session_is_active() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    let facade = spawn_facade_server(adapter.clone()).await;
    let chat = facade.chat_id.clone();
    let (mut phone, _) = connect(&facade, json!({})).await;
    let (mut desktop, _) = connect(&facade, json!({})).await;
    activate(&mut phone, &facade, &chat, 1).await;
    activate(&mut desktop, &facade, &chat, 1).await;
    let prompt = json!({ "sessionId": chat, "prompt": [{ "type": "text", "text": "hi" }] });
    request(&mut phone, 2, "session/prompt", prompt).await;

    adapter.sink().on_available_commands(vec![ProviderCommand {
        name: "memory".into(),
        description: "Manage memory".into(),
        hint: Some("show | add".into()),
    }]);
    for ws in [&mut phone, &mut desktop] {
        let list = next_list(ws).await;
        assert_eq!(names(&list), ["launch-config", "memory"]);
        assert_eq!(list[1]["input"]["hint"], "show | add");
    }

    let created = reqwest::Client::new()
        .post(
            facade
                .server
                .http_url("/api/adapters/tool-timing-cli/skills"),
        )
        .json(&json!({ "projectPath": facade.cwd(), "name": "deploy" }))
        .send()
        .await
        .unwrap();
    assert!(created.status().is_success());
    for ws in [&mut phone, &mut desktop] {
        assert_eq!(
            names(&next_list(ws).await),
            ["launch-config", "memory", "deploy"]
        );
    }
}
