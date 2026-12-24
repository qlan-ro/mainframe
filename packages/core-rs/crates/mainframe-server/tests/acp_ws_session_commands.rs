//! Slash commands as a plain ACP client sees them: listed in setup replies,
//! replaced in full on every connection where the session is active whenever
//! a source changes, and run from the prompt's text alone.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use mainframe_server::automations_deps::{AgentChatPort as _, ChatManagerPort};
use mainframe_types::command::ProviderCommand;
use mainframe_types::skill::SkillInvocation;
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
async fn every_connection_follows_each_change_and_the_runtime_catalog_ends_with_its_session() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    let facade = spawn_facade_server(adapter.clone()).await;
    let chat = facade.chat_id.clone();
    let (mut phone, _) = connect(&facade, json!({})).await;
    let (mut desktop, _) = connect(&facade, json!({})).await;
    activate(&mut phone, &facade, &chat, 1).await;
    activate(&mut desktop, &facade, &chat, 1).await;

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
        assert_eq!(names(&next_list(ws).await), ["launch-config", "deploy"]);
    }

    let prompt = json!({ "sessionId": chat, "prompt": [{ "type": "text", "text": "hi" }] });
    request(&mut phone, 2, "session/prompt", prompt).await;
    adapter.sink().on_available_commands(vec![ProviderCommand {
        name: "memory".into(),
        description: "Manage memory".into(),
        hint: Some("show | add".into()),
    }]);
    for ws in [&mut phone, &mut desktop] {
        let list = next_list(ws).await;
        assert_eq!(
            names(&list),
            ["launch-config", "memory"],
            "the runtime decides which skills it runs"
        );
        assert_eq!(list[1]["input"]["hint"], "show | add");
    }

    adapter.sink().on_exit(Some(0));
    for ws in [&mut phone, &mut desktop] {
        assert_eq!(names(&next_list(ws).await), ["launch-config", "deploy"]);
    }
}

#[tokio::test]
async fn a_listed_skill_reaches_the_agent_as_a_selection_beside_the_typed_text() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    adapter.shelf.put("review");
    adapter.shelf.select_by_path();
    let facade = spawn_facade_server(adapter.clone()).await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let params = json!({ "cwd": facade.cwd(), "mcpServers": [] });
    let created = request(&mut ws, 1, "session/new", params).await;
    assert_eq!(
        names(&next_list(&mut ws).await),
        ["launch-config", "review"]
    );

    let session = created["result"]["sessionId"].as_str().unwrap().to_owned();
    let text = "/review the diff";
    let prompt = json!({ "sessionId": session, "prompt": [{ "type": "text", "text": text }] });
    let reply = request(&mut ws, 2, "session/prompt", prompt).await;
    assert!(reply.get("result").is_some(), "prompt failed: {reply}");
    let skill = SkillInvocation {
        name: "review".into(),
        path: "/skills/review/SKILL.md".into(),
    };
    assert_eq!(adapter.sent(), [(text.to_owned(), Some(skill))]);
    assert_eq!(user_texts(&facade, &session).await, [text]);
}

#[tokio::test]
async fn a_skill_sent_before_the_first_scan_ends_still_runs() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    adapter.shelf.put("review");
    adapter.shelf.select_by_path();
    let facade = spawn_facade_server(adapter.clone()).await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let scan = adapter.shelf.scans.lock().await;
    let params = json!({ "cwd": facade.cwd(), "mcpServers": [] });
    let created = request(&mut ws, 1, "session/new", params).await;

    let session = &created["result"]["sessionId"];
    let text = "/review the diff";
    let prompt = json!({ "sessionId": session, "prompt": [{ "type": "text", "text": text }] });
    let finish_scan = async {
        let sent = async || !adapter.sent().is_empty();
        let (wait, step) = (Duration::from_millis(200), Duration::from_millis(5));
        let early = mainframe_runtime::test_support::poll_until(wait, step, sent);
        assert!(early.await.is_err(), "sent before the scan ended");
        drop(scan);
    };
    let (reply, ()) = tokio::join!(request(&mut ws, 2, "session/prompt", prompt), finish_scan);
    assert!(reply.get("result").is_some(), "prompt failed: {reply}");
    let skill = SkillInvocation {
        name: "review".into(),
        path: "/skills/review/SKILL.md".into(),
    };
    assert_eq!(adapter.sent(), [(text.to_owned(), Some(skill))]);
}

/// The prompt after the Stop is admitted only once the Stop has had its turn.
#[tokio::test]
async fn a_stop_does_not_wait_for_the_first_skill_scan() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    adapter.shelf.put("review");
    adapter.shelf.select_by_path();
    let facade = spawn_facade_server(adapter.clone()).await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let _scan = adapter.shelf.scans.lock().await;
    let params = json!({ "cwd": facade.cwd(), "mcpServers": [] });
    let created = request(&mut ws, 1, "session/new", params).await;
    let session = &created["result"]["sessionId"];
    let prompt = |id: i64, text: &str| {
        json!({ "jsonrpc": "2.0", "id": id, "method": "session/prompt",
            "params": { "sessionId": session, "prompt": [{ "type": "text", "text": text }] } })
    };

    ws.send_json(&prompt(2, "/review the diff")).await;
    let cancel = json!({ "jsonrpc": "2.0", "method": "session/cancel",
        "params": { "sessionId": session } });
    ws.send_json(&cancel).await;
    let stopped = read_until(&mut ws, |frame| frame["id"] == json!(2)).await;
    assert_eq!(stopped["error"]["code"], json!(-32800), "{stopped}");

    ws.send_json(&prompt(3, "hi")).await;
    let next = read_until(&mut ws, |frame| frame["id"] == json!(3)).await;
    assert!(next.get("result").is_some(), "prompt failed: {next}");
    assert_eq!(adapter.sent(), [("hi".to_owned(), None)]);
}

async fn user_texts(facade: &support::facade::FacadeServer, chat: &str) -> Vec<String> {
    let url = facade
        .server
        .http_url(&format!("/api/chats/{chat}/messages"));
    let payload: Value = reqwest::get(url).await.unwrap().json().await.unwrap();
    let messages = payload["data"]["messages"].as_array().unwrap();
    messages
        .iter()
        .filter(|message| message["type"] == "user")
        .flat_map(|message| message["content"].as_array().unwrap())
        .filter_map(|block| block["text"].as_str().map(str::to_owned))
        .collect()
}

#[tokio::test]
async fn an_automation_step_selects_the_skill_its_prompt_picks() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    adapter.shelf.put("review");
    adapter.shelf.select_by_path();
    let facade = spawn_facade_server(adapter.clone()).await;
    let ctx = &facade.server.ctx;
    let port = ChatManagerPort::new(
        ctx.chat.chat_manager.clone(),
        ctx.core.adapter_registry.clone(),
    );
    let review = SkillInvocation {
        name: "review".into(),
        path: "/skills/review/SKILL.md".into(),
    };
    let steps = [
        ("/review the diff", Some(review)),
        ("/unknown", None),
        ("/etc/hosts is wrong", None),
        ("review the diff", None),
    ];
    for (prompt, _) in &steps {
        let chat = facade.create_chat().await;
        port.send_message(&chat, prompt).await.unwrap();
    }
    assert_eq!(
        adapter.sent(),
        steps.map(|(prompt, skill)| (prompt.to_owned(), skill))
    );
    assert_eq!(adapter.shelf.listed_at(), [facade.cwd(), facade.cwd()]);
}

#[tokio::test]
async fn an_automation_step_sends_its_prompt_as_text_when_the_skills_cannot_be_listed() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    adapter.shelf.select_by_path();
    adapter.shelf.broken.store(true, Ordering::Relaxed);
    let facade = spawn_facade_server(adapter.clone()).await;
    let ctx = &facade.server.ctx;
    let (chats, adapters) = (&ctx.chat.chat_manager, &ctx.core.adapter_registry);
    let port = ChatManagerPort::new(chats.clone(), adapters.clone());

    let prompt = "/review the diff";
    port.send_message(&facade.chat_id, prompt).await.unwrap();
    assert_eq!(adapter.sent(), [(prompt.to_owned(), None)]);
}
