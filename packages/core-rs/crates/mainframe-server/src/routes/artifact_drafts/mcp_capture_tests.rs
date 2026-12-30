//! `artifact_create` over `/mcp`: an agent's draft lands in its own chat's
//! project, from its own directory, and nowhere else.

use mainframe_db::artifact_drafts as drafts;
use mainframe_types::chat::{NewChat, ProcessState};
use mainframe_types::chat_patch::ChatPatch;
use serde_json::{Value, json};

use super::{Server, StatusCode, rpc};
use crate::chat_test_support::StubAdapter;

pub(super) struct Caller {
    pub project: String,
    pub other_project: String,
    pub token: String,
}

fn project_dir(file: &str, body: &str) -> String {
    let dir = std::env::temp_dir().join(format!("mf-capture-{}", nanoid::nanoid!()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join(file), body).unwrap();
    dir.to_string_lossy().into_owned()
}

pub(super) async fn caller(server: &Server, working: bool) -> Caller {
    server
        .ctx
        .core
        .adapter_registry
        .register(StubAdapter::new("claude", false));
    let own = project_dir("index.html", "<p>mine</p>");
    let other = project_dir("index.html", "<p>theirs</p>");
    let (project, other_project, chat_id) = server
        .ctx
        .core
        .db
        .call(move |d| {
            let project = d.projects.create(&own, None)?;
            let other = d.projects.create(&other, None)?;
            let chat = d.chats.create(&NewChat {
                project_id: project.id.clone(),
                adapter_id: "claude".into(),
                ..Default::default()
            })?;
            let state = working.then_some(ProcessState::Working);
            d.chats.update(
                &chat.id,
                &ChatPatch {
                    process_state: Some(state),
                    ..Default::default()
                },
            )?;
            Ok((project.id, other.id, chat.id))
        })
        .await
        .unwrap();
    let token = server
        .ctx
        .chat
        .orchestration
        .issue_launch(&chat_id, "sess")
        .await
        .token;
    Caller {
        project,
        other_project,
        token: token.expose().to_string(),
    }
}

async fn create(server: &Server, caller: &Caller, args: Value) -> Value {
    call_tool(server, caller, "artifact_create", args).await
}

pub(super) async fn call_tool(server: &Server, caller: &Caller, name: &str, args: Value) -> Value {
    let call = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
        "params": { "name": name, "arguments": args,
            "_meta": { "claudecode/toolUseId": "toolu_capture" } } });
    let (status, body) = rpc(server, &caller.token, call).await;
    assert_eq!(status, StatusCode::OK);
    body["result"].clone()
}

async fn stored(server: &Server, project: &str) -> Vec<drafts::Summary> {
    let project = project.to_string();
    server
        .ctx
        .core
        .db
        .call(move |d| drafts::list(d, &project))
        .await
        .unwrap()
}

#[tokio::test]
async fn a_working_chat_saves_a_private_draft_of_its_own_files() {
    let server = Server::start().await;
    let caller = caller(&server, true).await;
    let result = create(
        &server,
        &caller,
        json!({ "title": "Report", "entrypoint": "index.html" }),
    )
    .await;

    assert_eq!(result["isError"], false, "{result}");
    let reference = &result["structuredContent"];
    assert_eq!(reference["title"], "Report");
    assert_eq!(reference["revision"], 1);
    let id = reference["artifactId"].as_str().unwrap().to_string();
    let project = caller.project.clone();
    let draft = server
        .ctx
        .core
        .db
        .call(move |d| drafts::get(d, &project, &id))
        .await
        .unwrap();
    assert_eq!(draft.files[0].content, b"<p>mine</p>");
    assert!(draft.summary.locally_created);
    assert!(stored(&server, &caller.other_project).await.is_empty());
}

#[tokio::test]
async fn refusals_store_nothing() {
    let server = Server::start().await;
    let working = caller(&server, true).await;
    let idle = caller(&server, false).await;
    let cases = [
        (
            "outside",
            &working,
            json!({ "title": "R", "entrypoint": "../index.html" }),
        ),
        (
            "missing",
            &working,
            json!({ "title": "R", "entrypoint": "gone.html" }),
        ),
        (
            "project",
            &working,
            json!({ "title": "R", "entrypoint": "index.html",
            "projectId": working.other_project }),
        ),
        (
            "idle",
            &idle,
            json!({ "title": "R", "entrypoint": "index.html" }),
        ),
    ];
    for (name, caller, args) in cases {
        let result = create(&server, caller, args).await;
        assert_eq!(result["isError"], true, "{name}: {result}");
        assert!(stored(&server, &caller.project).await.is_empty(), "{name}");
        assert!(
            stored(&server, &caller.other_project).await.is_empty(),
            "{name}"
        );
    }
}
