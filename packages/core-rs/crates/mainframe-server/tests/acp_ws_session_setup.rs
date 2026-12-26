//! `session/new` and `session/list` as a plain ACP client uses them.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::collections::BTreeSet;
use std::sync::Arc;

use mainframe_adapter_mock::MockCliAdapter;
use mainframe_chat::chat_surface::ChatSurface;
use mainframe_types::chat::NO_PROJECT_ID;
use serde_json::{Value, json};
use support::WsClient;
use support::facade::{
    FacadeServer, connect, read_until, request, revision_event, spawn_facade_server,
};
use support::tool_timing_adapter::ToolTimingAdapter;

async fn mock_server() -> FacadeServer {
    spawn_facade_server(Arc::new(MockCliAdapter::default())).await
}

fn session_ids(sessions: &[Value]) -> BTreeSet<String> {
    sessions
        .iter()
        .map(|session| session["sessionId"].as_str().unwrap().to_owned())
        .collect()
}

/// Every session `params` lists, following `nextCursor` to the end.
async fn list_all(ws: &mut WsClient, mut params: Value) -> Vec<Value> {
    let mut sessions = Vec::new();
    for id in 100.. {
        let reply = request(ws, id, "session/list", params.clone()).await;
        let page = &reply["result"];
        sessions.extend(page["sessions"].as_array().expect("a page").iter().cloned());
        match page.get("nextCursor").filter(|cursor| !cursor.is_null()) {
            Some(cursor) => params["cursor"] = cursor.clone(),
            None => break,
        }
    }
    sessions
}

#[tokio::test]
async fn a_plain_client_creates_an_active_chat_in_the_project_at_its_cwd() {
    let facade = spawn_facade_server(Arc::new(ToolTimingAdapter::default())).await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let params = json!({ "cwd": facade.cwd(), "mcpServers": [] });
    let reply = request(&mut ws, 1, "session/new", params).await;
    let session = reply["result"]["sessionId"]
        .as_str()
        .expect("created")
        .to_owned();
    assert_eq!(
        reply["result"]["_meta"]["_mainframe.dev"],
        json!({ "projectId": facade.project_id })
    );

    let hub = &facade.server.ctx.chat.facade_hub;
    hub.on_chat_surface_event(revision_event(&session, "hello"));
    read_until(&mut ws, |frame| {
        frame["method"] == "session/update" && frame["params"]["sessionId"] == json!(session)
    })
    .await;
    let prompt = json!({ "sessionId": session, "prompt": [{ "type": "text", "text": "hi" }] });
    let accepted = request(&mut ws, 2, "session/prompt", prompt).await;
    assert!(
        accepted.get("result").is_some(),
        "the new session is active: {accepted}"
    );

    let listed = list_all(&mut ws, json!({ "cwd": facade.cwd() })).await;
    assert!(session_ids(&listed).contains(&session));
}

#[tokio::test]
async fn session_new_refuses_a_setup_it_cannot_honour() {
    let facade = mock_server().await;
    let (cwd, project) = (facade.cwd(), facade.project_id.clone());
    let elsewhere = tempfile::tempdir().unwrap();
    let elsewhere = elsewhere.path().to_string_lossy().into_owned();
    let server = json!({ "name": "x", "command": "/bin/true", "args": [], "env": [] });
    let meta = |value: Value| json!({ "_mainframe.dev": value });
    let cases = [
        (
            "a task key that names no task",
            json!({ "cwd": cwd, "_meta": meta(json!({ "projectId": project, "taskKey": "issue:p1" })) }),
        ),
        ("a relative cwd", json!({ "cwd": "relative/dir" })),
        ("an unregistered cwd", json!({ "cwd": elsewhere })),
        (
            "an MCP server",
            json!({ "cwd": cwd, "mcpServers": [server] }),
        ),
        (
            "a system prompt",
            json!({ "cwd": cwd, "systemPrompt": "be brief" }),
        ),
        (
            "a scratch chat outside the scratch root",
            json!({ "cwd": cwd, "_meta": meta(json!({ "noProject": true })) }),
        ),
        (
            "a worktree without its branch",
            json!({ "cwd": cwd, "_meta": meta(json!({ "projectId": project, "worktreePath": cwd })) }),
        ),
        (
            "a project named at another cwd",
            json!({ "cwd": elsewhere, "_meta": meta(json!({ "projectId": project })) }),
        ),
        (
            "an unknown project",
            json!({ "cwd": cwd, "_meta": meta(json!({ "projectId": "missing" })) }),
        ),
    ];
    let (mut ws, _) = connect(&facade, json!({})).await;
    for (id, (name, params)) in (1..).zip(cases) {
        let reply = request(&mut ws, id, "session/new", params).await;
        assert_eq!(reply["error"]["code"], json!(-32602), "{name}: {reply}");
    }
    let listed = list_all(&mut ws, json!({})).await;
    assert_eq!(
        session_ids(&listed),
        BTreeSet::from([facade.chat_id.clone()])
    );
}

#[tokio::test]
async fn a_session_started_for_a_task_says_so_on_its_chat_and_a_repeat_returns_it() {
    let facade = mock_server().await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let meta = json!({ "projectId": facade.project_id, "taskKey": "todo:t1", "requestId": "r1" });
    let params = json!({ "cwd": facade.cwd(), "_meta": { "_mainframe.dev": meta } });
    let reply = request(&mut ws, 1, "session/new", params.clone()).await;
    let repeated = request(&mut ws, 2, "session/new", params).await;
    assert_eq!(repeated["result"], reply["result"]);
    let session = reply["result"]["sessionId"].as_str().unwrap().to_owned();
    let chats = &facade.server.ctx.core.db;
    let chat = chats.call(move |db| db.chats.get(&session)).await.unwrap();
    assert_eq!(chat.unwrap().task_key.as_deref(), Some("todo:t1"));
}

/// The advertised scratch root, and a new chat without a project created below it.
async fn new_scratch_chat(ws: &mut WsClient, init: &Value) -> (String, Value) {
    let root = init["capabilities"]["session"]["_meta"]["_mainframe.dev"]["scratchRoot"]
        .as_str()
        .expect("the scratch root is advertised")
        .to_owned();
    let params = json!({ "cwd": root, "_meta": { "_mainframe.dev": { "noProject": true } } });
    (root, request(ws, 1, "session/new", params).await)
}

#[tokio::test]
async fn a_scratch_chat_runs_below_the_advertised_root_and_resumes_only_there() {
    let facade = mock_server().await;
    let (mut ws, init) = connect(&facade, json!({})).await;
    let (root, reply) = new_scratch_chat(&mut ws, &init).await;
    let session = reply["result"]["sessionId"]
        .as_str()
        .expect("created")
        .to_owned();
    let meta = &reply["result"]["_meta"]["_mainframe.dev"];
    assert_eq!(meta["projectId"], json!(NO_PROJECT_ID));
    let cwd = meta["cwd"].as_str().unwrap().to_owned();
    assert_eq!(cwd, format!("{root}/{session}"));

    let (mut other, _) = connect(&facade, json!({})).await;
    let at_root = json!({ "sessionId": session, "cwd": root });
    let refused = request(&mut other, 1, "session/resume", at_root).await;
    assert_eq!(refused["error"]["code"], json!(-32602));
    let at_home = json!({ "sessionId": session, "cwd": cwd });
    let resumed = request(&mut other, 2, "session/resume", at_home).await;
    assert!(resumed.get("result").is_some(), "{resumed}");
    let listed = list_all(&mut other, json!({ "cwd": cwd })).await;
    assert_eq!(session_ids(&listed), BTreeSet::from([session]));
    assert_eq!(listed[0]["cwd"], json!(cwd));
}

#[tokio::test]
async fn a_side_chat_of_a_scratch_chat_resumes_in_the_directory_its_record_names() {
    let facade = mock_server().await;
    let (mut ws, init) = connect(&facade, json!({})).await;
    let (root, reply) = new_scratch_chat(&mut ws, &init).await;
    let parent = reply["result"]["sessionId"].as_str().expect("created");
    let http = reqwest::Client::new();
    let url = facade
        .server
        .http_url(&format!("/api/chats/{parent}/side-chat"));
    let opened: Value = http.post(url).send().await.unwrap().json().await.unwrap();
    let side = opened["data"]["id"]
        .as_str()
        .expect("a side chat")
        .to_owned();
    let url = facade.server.http_url(&format!("/api/chats/{side}"));
    let record: Value = http.get(url).send().await.unwrap().json().await.unwrap();
    let home = record["data"]["scratchPath"]
        .as_str()
        .expect("its directory");
    assert_eq!(home, format!("{root}/{parent}"));
    assert_eq!(opened["data"]["scratchPath"], json!(home));

    let (mut other, _) = connect(&facade, json!({})).await;
    let guessed = json!({ "sessionId": side, "cwd": format!("{root}/{side}") });
    let refused = request(&mut other, 1, "session/resume", guessed).await;
    assert_eq!(refused["error"]["code"], json!(-32602));
    let at_home = json!({ "sessionId": side, "cwd": home });
    let resumed = request(&mut other, 2, "session/resume", at_home).await;
    assert!(resumed.get("result").is_some(), "{resumed}");
}

#[tokio::test]
async fn session_list_pages_this_adapters_resumable_chats_newest_first() {
    let facade = mock_server().await;
    let mut here = BTreeSet::from([facade.chat_id.clone()]);
    for _ in 0..50 {
        here.insert(facade.create_chat().await);
    }
    facade
        .add_chat(&facade.project_id, "other-cli", false)
        .await;
    facade
        .add_chat(&facade.project_id, &facade.profile, true)
        .await;
    let elsewhere_dir = tempfile::tempdir().unwrap();
    let elsewhere_cwd = elsewhere_dir.path().to_string_lossy().into_owned();
    let elsewhere_project = facade.server.create_project(&elsewhere_cwd).await;
    let elsewhere = facade
        .add_chat(&elsewhere_project, &facade.profile, false)
        .await;

    let (mut ws, _) = connect(&facade, json!({})).await;
    let first = request(&mut ws, 1, "session/list", json!({ "cwd": facade.cwd() })).await;
    let page = first["result"]["sessions"].as_array().unwrap();
    assert_eq!(page.len(), 50);
    assert!(first["result"]["nextCursor"].is_string());
    let stamps: Vec<&str> = page
        .iter()
        .map(|s| s["updatedAt"].as_str().unwrap())
        .collect();
    assert!(
        stamps.windows(2).all(|pair| pair[0] >= pair[1]),
        "newest first"
    );
    let project_meta = json!({ "_mainframe.dev": { "projectId": facade.project_id } });
    assert!(
        page.iter()
            .all(|s| s["cwd"] == json!(facade.cwd()) && s["_meta"] == project_meta)
    );

    let listed_here = list_all(&mut ws, json!({ "cwd": facade.cwd() })).await;
    assert_eq!(session_ids(&listed_here), here);
    let listed_elsewhere = list_all(&mut ws, json!({ "cwd": elsewhere_cwd })).await;
    assert_eq!(
        session_ids(&listed_elsewhere),
        BTreeSet::from([elsewhere.clone()])
    );
    let mut everywhere = here;
    everywhere.insert(elsewhere);
    assert_eq!(session_ids(&list_all(&mut ws, json!({})).await), everywhere);
}

#[tokio::test]
async fn session_list_refuses_relative_cwds_and_foreign_cursors() {
    let facade = mock_server().await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let relative = request(&mut ws, 1, "session/list", json!({ "cwd": "relative" })).await;
    assert_eq!(relative["error"]["code"], json!(-32602));
    let foreign = request(&mut ws, 2, "session/list", json!({ "cursor": "bogus" })).await;
    assert_eq!(foreign["error"]["code"], json!(-32602));
    let empty_dir = tempfile::tempdir().unwrap();
    let params = json!({ "cwd": empty_dir.path().to_string_lossy() });
    let empty = request(&mut ws, 3, "session/list", params).await;
    assert_eq!(empty["result"], json!({ "sessions": [] }));
}
