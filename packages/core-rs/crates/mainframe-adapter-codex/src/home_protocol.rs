use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::Notify;

use crate::jsonrpc::{JsonRpcClient, JsonRpcHandlers};
use crate::session::build_app_server_command;

struct AppServer {
    rpc: JsonRpcClient,
    turn_completed: Arc<Notify>,
}

impl AppServer {
    async fn start(executable: &str, user_home: &Path, codex_home: Option<&Path>) -> Self {
        let path = "/usr/bin:/bin";
        let mut command = build_app_server_command(executable, Some(user_home), path, codex_home);
        let env: Vec<_> = command
            .as_std()
            .get_envs()
            .filter_map(|(key, value)| Some((key.to_owned(), value?.to_owned())))
            .collect();
        command.env_clear().envs(env).env("HOME", user_home);
        let child = command.spawn().expect("start the test app-server");
        let turn_completed = Arc::new(Notify::new());
        let done = turn_completed.clone();
        let rpc = JsonRpcClient::new(
            child,
            JsonRpcHandlers {
                on_activity: Box::new(|| {}),
                on_notification: Box::new(move |method, _| {
                    if method == "turn/completed" {
                        done.notify_one();
                    }
                }),
                on_request: Box::new(|_, _, _| {}),
                on_error: Box::new(|_| {}),
                on_exit: Box::new(|_| {}),
            },
        );
        let app = Self {
            rpc,
            turn_completed,
        };
        app.request(
            "initialize",
            json!({
                "clientInfo": {"name": "mainframe", "title": "Mainframe", "version": "1"},
                "capabilities": {"experimentalApi": true},
            }),
        )
        .await;
        app.rpc.notify("initialized", None);
        app
    }

    async fn request(&self, method: &str, params: Value) -> Value {
        self.rpc
            .request(method, Some(params))
            .await
            .unwrap_or_else(|error| panic!("{method} failed: {error}"))
    }

    async fn add_user_turn(&self, thread_id: &str) {
        self.request(
            "turn/start",
            json!({
                "threadId": thread_id,
                "input": [{"type": "text", "text": "Test fixture", "text_elements": []}],
            }),
        )
        .await;
        tokio::time::timeout(Duration::from_secs(10), self.turn_completed.notified())
            .await
            .expect("fixture turn should complete after the local connection fails");
    }

    async fn thread_ids(&self) -> Vec<String> {
        let result = self
            .request(
                "thread/list",
                json!({
                    "archived": false,
                    "modelProviders": [],
                    "sourceKinds": [],
                    "useStateDbOnly": true,
                }),
            )
            .await;
        result["data"]
            .as_array()
            .unwrap()
            .iter()
            .map(|thread| thread["id"].as_str().unwrap().to_owned())
            .collect()
    }

    async fn close(self) {
        self.rpc.close();
        self.rpc.closed().await;
    }
}

impl Drop for AppServer {
    fn drop(&mut self) {
        self.rpc.close();
    }
}

#[tokio::test]
#[ignore = "requires CODEX_TEST_EXECUTABLE pointing to Codex CLI 0.174 or newer"]
async fn isolated_thread_survives_restart_and_fork_and_stays_out_of_owner_list() {
    let executable = std::env::var("CODEX_TEST_EXECUTABLE").expect("set CODEX_TEST_EXECUTABLE");
    assert!(Path::new(&executable).is_absolute());
    let root = tempfile::Builder::new()
        .prefix("mf-codex-home-")
        .tempdir_in("/tmp")
        .unwrap();
    std::fs::create_dir(root.path().join(".codex")).unwrap();
    let isolated = root.path().join("codex-home");
    std::fs::create_dir(&isolated).unwrap();
    let reject = configure_local_model(&isolated).await;

    let app = AppServer::start(&executable, root.path(), Some(&isolated)).await;
    let start = app
        .request(
            "thread/start",
            json!({
                "cwd": root.path(), "historyMode": "paginated",
                "approvalPolicy": "never", "sandbox": "read-only",
            }),
        )
        .await;
    let thread_id = start["thread"]["id"].as_str().unwrap();
    app.add_user_turn(thread_id).await;
    tokio::time::timeout(Duration::from_secs(10), reject)
        .await
        .unwrap()
        .unwrap();
    app.close().await;

    let app = AppServer::start(&executable, root.path(), Some(&isolated)).await;
    let resumed = app
        .request("thread/resume", json!({"threadId": thread_id}))
        .await;
    assert_eq!(resumed["thread"]["id"], thread_id);
    let fork = app
        .request("thread/fork", json!({"threadId": thread_id}))
        .await;
    assert_eq!(fork["thread"]["forkedFromId"], thread_id);
    let fork_id = fork["thread"]["id"].as_str().unwrap();
    let ids = app.thread_ids().await;
    assert!(ids.iter().any(|id| id == thread_id));
    assert_ne!(fork_id, thread_id);
    app.close().await;

    let app = AppServer::start(&executable, root.path(), None).await;
    assert!(app.thread_ids().await.is_empty());
    app.close().await;
}

async fn configure_local_model(home: &Path) -> tokio::task::JoinHandle<()> {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    std::fs::write(
        home.join("config.toml"),
        format!(
            r#"
model_provider = "offline"
model = "gpt-5.4"

[model_providers.offline]
name = "Offline fixture"
base_url = "http://{addr}/v1"
wire_api = "responses"
request_max_retries = 0
stream_max_retries = 0
"#
        ),
    )
    .unwrap();
    tokio::spawn(async move {
        let (mut client, _) = listener.accept().await.unwrap();
        let mut bytes = [0; 4096];
        assert!(client.read(&mut bytes).await.unwrap() > 0);
        client
            .write_all(
                b"HTTP/1.1 400 Bad Request\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
            )
            .await
            .unwrap();
        client.shutdown().await.unwrap();
    })
}
