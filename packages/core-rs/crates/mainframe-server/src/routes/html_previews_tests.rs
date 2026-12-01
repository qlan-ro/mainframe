//! `html_render` end to end: published through `/mcp` with a chat's own
//! credential, as Claude and Codex both call it, then read back through
//! `GET /api/chats/{chatId}/html-previews/{previewId}`.

use mainframe_types::chat::{NewChat, ProcessState};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::html_preview::MAX_HTML_PREVIEW_BYTES;
use serde_json::{Value, json};

use super::{Server, StatusCode, rpc};
use crate::chat_test_support::StubAdapter;

const PAGE: &str = "<!doctype html><title>t</title><p>Hello</p>";

impl Server {
    /// A chat on `adapter` mid-turn (only a live turn may publish), with
    /// its own credential.
    async fn working_chat(&self, adapter: &str, parent: Option<&str>) -> (String, String) {
        self.ctx
            .core
            .adapter_registry
            .register(StubAdapter::new(adapter, false));
        let dir = std::env::temp_dir().join(format!("mf-preview-{}", nanoid::nanoid!()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.to_string_lossy().into_owned();
        let adapter = adapter.to_string();
        let parent = parent.map(str::to_string);
        let chat_id = self
            .ctx
            .core
            .db
            .call(move |d| {
                let project = d.projects.create(&path, None)?;
                let chat = d.chats.create(&NewChat {
                    project_id: project.id,
                    adapter_id: adapter,
                    ..Default::default()
                })?;
                if let Some(parent) = parent {
                    d.connection().execute(
                        "UPDATE chats SET parent_chat_id = ?1, created_by_chat_id = ?1 WHERE id = ?2",
                        [&parent, &chat.id],
                    )?;
                }
                d.chats.update(
                    &chat.id,
                    &ChatPatch {
                        process_state: Some(Some(ProcessState::Working)),
                        ..Default::default()
                    },
                )?;
                Ok(chat.id)
            })
            .await
            .unwrap();
        let service = self.ctx.chat.orchestration.clone();
        let token = service.issue_launch(&chat_id, "sess").token;
        (chat_id, token.expose().to_string())
    }

    async fn fetch_preview(&self, chat_id: &str, preview_id: &str) -> (StatusCode, Value) {
        let url = format!(
            "{}/api/chats/{chat_id}/html-previews/{preview_id}",
            self.base.trim_end_matches("/mcp")
        );
        let res = reqwest::get(url).await.unwrap();
        let status = res.status();
        (status, res.json().await.unwrap_or(Value::Null))
    }
}

async fn render(server: &Server, token: &str, args: Value) -> Value {
    let call = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
        "params": { "name": "html_render", "arguments": args } });
    let (status, body) = rpc(server, token, call).await;
    assert_eq!(status, StatusCode::OK);
    body["result"].clone()
}

#[tokio::test]
async fn claude_and_codex_chats_publish_and_read_back_their_previews() {
    let server = Server::start().await;
    for adapter in ["claude", "codex"] {
        let (chat_id, token) = server.working_chat(adapter, None).await;
        let result = render(&server, &token, json!({ "html": PAGE, "title": "Hello" })).await;
        assert_eq!(result["isError"], false, "{adapter}");
        let reference = &result["structuredContent"];
        let text: Value =
            serde_json::from_str(result["content"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(&text, reference, "the text the CLI keeps is the reference");
        assert_eq!(reference["title"], "Hello");
        assert_eq!(reference["bytes"], PAGE.len());
        let preview_id = reference["previewId"].as_str().unwrap();

        let (status, body) = server.fetch_preview(&chat_id, preview_id).await;
        assert_eq!(status, StatusCode::OK, "{adapter}");
        assert_eq!(body["data"]["html"], PAGE);
        assert_eq!(body["data"]["chatId"], chat_id.as_str());
        assert_eq!(body["data"]["title"], "Hello");
    }
}

#[tokio::test]
async fn a_reference_resolves_only_in_the_chat_that_published_it() {
    let server = Server::start().await;
    let (parent, parent_token) = server.working_chat("claude", None).await;
    let (child, child_token) = server.working_chat("codex", Some(&parent)).await;

    let from_child = render(&server, &child_token, json!({ "html": PAGE })).await;
    let child_preview = from_child["structuredContent"]["previewId"]
        .as_str()
        .unwrap();
    assert_eq!(
        server.fetch_preview(&child, child_preview).await.0,
        StatusCode::OK
    );
    // The parent cannot read its child's preview by reusing the reference.
    assert_eq!(
        server.fetch_preview(&parent, child_preview).await.0,
        StatusCode::NOT_FOUND
    );

    let from_parent = render(&server, &parent_token, json!({ "html": PAGE })).await;
    let parent_preview = from_parent["structuredContent"]["previewId"]
        .as_str()
        .unwrap();
    assert_ne!(parent_preview, child_preview);
    assert_eq!(
        server.fetch_preview(&child, parent_preview).await.0,
        StatusCode::NOT_FOUND
    );
    // A forged id or a malformed one resolves to nothing.
    assert_eq!(
        server.fetch_preview(&parent, "hp_forged").await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        server.fetch_preview(&parent, "..%2Fx").await.0,
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
async fn a_retry_returns_the_same_preview_and_oversized_input_is_refused() {
    let server = Server::start().await;
    let (chat_id, token) = server.working_chat("claude", None).await;
    let first = render(&server, &token, json!({ "html": PAGE })).await;
    let again = render(&server, &token, json!({ "html": PAGE })).await;
    assert_eq!(first["structuredContent"], again["structuredContent"]);

    let oversized = "x".repeat(MAX_HTML_PREVIEW_BYTES + 1);
    let refused = render(&server, &token, json!({ "html": oversized })).await;
    assert_eq!(refused["isError"], true);
    assert_eq!(
        refused["structuredContent"]["error"]["code"],
        "invalid_request"
    );
    let stored = server
        .ctx
        .core
        .db
        .call(move |d| {
            Ok(d.connection().query_row(
                "SELECT COUNT(*) FROM html_previews WHERE chat_id = ?",
                [chat_id],
                |row| row.get::<_, i64>(0),
            )?)
        })
        .await
        .unwrap();
    assert_eq!(stored, 1);
}

#[tokio::test]
async fn discarding_the_chat_removes_its_previews() {
    let server = Server::start().await;
    let (chat_id, token) = server.working_chat("claude", None).await;
    let result = render(&server, &token, json!({ "html": PAGE })).await;
    let preview_id = result["structuredContent"]["previewId"]
        .as_str()
        .unwrap()
        .to_string();
    server
        .ctx
        .chat
        .chat_manager
        .discard_chat(&chat_id)
        .await
        .unwrap();
    assert_eq!(
        server.fetch_preview(&chat_id, &preview_id).await.0,
        StatusCode::NOT_FOUND
    );
    let left = server
        .ctx
        .core
        .db
        .call(|d| {
            Ok(d.connection()
                .query_row("SELECT COUNT(*) FROM html_previews", [], |row| {
                    row.get::<_, i64>(0)
                })?)
        })
        .await
        .unwrap();
    assert_eq!(left, 0);
}
