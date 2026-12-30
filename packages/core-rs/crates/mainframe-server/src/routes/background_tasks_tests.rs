use mainframe_types::background_task::BackgroundTask;
use serde_json::{Value, json};

use super::*;
use crate::routes::route_test_support::RouteClient;

#[tokio::test]
async fn a_recovered_task_is_listed_but_has_no_output_and_cannot_be_stopped() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let task: BackgroundTask = serde_json::from_value(json!({
        "id": "task-1", "kind": "bash", "toolName": "Bash", "toolUseId": "tool-1",
        "command": "sleep 1", "description": "d", "outputPath": Value::Null,
        "startedAt": 0, "status": "running", "recovered": true
    }))
    .unwrap();
    client.ctx.core.background_tasks.adopt("c1", task);

    let tasks = "/api/chats/c1/background-tasks";
    let listed = client.data(&format!("GET {tasks}"), "").await;
    assert_eq!(listed["tasks"][0]["id"], "task-1");
    let refusals = format!(
        "GET {tasks}/task-1/output | | no_output
        POST {tasks}/task-1/kill | | this work started before a restart, so it can’t be stopped here"
    );
    client.assert_refused(409, &refusals).await;
}

#[tokio::test]
async fn a_server_left_running_is_named_on_its_chat_but_is_no_work() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let route = format!("GET /api/chats/{}", chat.id);
    let run = |id: &str, command: &str, port: Option<u16>| {
        let task: BackgroundTask = serde_json::from_value(json!({
            "id": id, "kind": "bash", "toolName": "Bash", "toolUseId": id,
            "command": command, "description": "d", "startedAt": 0,
            "status": "running", "port": port
        }))
        .unwrap();
        client.ctx.core.background_tasks.adopt(&chat.id, task);
    };
    run("server", "cd web && pnpm preview", Some(4173));
    let shown = client.data(&route, "").await;
    assert_eq!(shown["displayStatus"], "idle");
    assert_eq!(
        shown["backgroundActivity"]["tasks"][0]["server"],
        json!({ "command": "pnpm preview", "port": 4173 })
    );
    run("build", "pnpm build", None);
    let shown = client.data(&route, "").await;
    assert_eq!(shown["displayStatus"], "working");
}

#[tokio::test]
async fn output_is_the_tail_and_says_when_it_leaves_out_the_start() {
    let file = tempfile::NamedTempFile::new().unwrap();
    let path = file.path().to_str().unwrap();
    for (content, tail, truncated) in [("abcdef", "cdef", Some("true")), ("abcd", "abcd", None)] {
        std::fs::write(path, content).unwrap();
        let response = tail_response(read_tail(path, 4).await.unwrap());
        let header = |name| response.headers().get(name).map(|v| v.to_str().unwrap());
        assert_eq!(header("x-output-truncated"), truncated, "{content}");
        // The app's origin is not the daemon's; a header it can't read marks nothing.
        let exposed = header("access-control-expose-headers");
        assert_eq!(exposed, Some("x-output-truncated"), "{content}");
        let body = axum::body::to_bytes(response.into_body(), usize::MAX).await;
        assert_eq!(body.unwrap(), tail, "{content}");
    }
}
