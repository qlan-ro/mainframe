use mainframe_adapter_api::adapter::HtmlStreamEvent;
use serde_json::{Value, json};

use super::{Server, StatusCode};

impl Server {
    fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base.trim_end_matches("/mcp"))
    }

    async fn preview_status(&self, chat: &str) -> Value {
        let url = self.url(&format!("/api/chats/{chat}/html-previews"));
        let body: Value = reqwest::get(url).await.unwrap().json().await.unwrap();
        body["data"].clone()
    }

    async fn set_auto_previews(&self, enabled: bool) {
        let response = reqwest::Client::new()
            .put(self.url("/api/settings/general"))
            .json(&json!({ "autoHtmlPreviews": enabled }))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
    }

    fn write_html(&self, chat: &str, event: HtmlStreamEvent) {
        let live = self.ctx.chat.chat_manager.live_html();
        live.apply(chat, "sess", event);
    }

    async fn live_ticket(&self, chat: &str, call: &str) -> (StatusCode, Value) {
        let url = self.url(&format!("/api/chats/{chat}/html-previews/live/{call}"));
        let response = reqwest::Client::new().post(url).send().await.unwrap();
        (response.status(), response.json().await.unwrap())
    }
}

fn started() -> HtmlStreamEvent {
    HtmlStreamEvent::Started {
        tool_call_id: "toolu_1".into(),
        path: Some("/w/page.html".into()),
    }
}

#[tokio::test]
async fn a_document_being_written_is_served_as_it_grows() {
    let server = Server::start().await;
    server.write_html("chat", started());
    server.write_html("chat", HtmlStreamEvent::Appended("<p>one".into()));
    assert_eq!(
        server.preview_status("chat").await,
        json!({ "enabled": false, "live": { "toolCallId": "toolu_1", "path": "/w/page.html" } })
    );

    let (status, body) = server.live_ticket("chat", "toolu_1").await;
    assert_eq!(status, StatusCode::OK);
    let ticket = body["data"]["ticket"].as_str().unwrap();
    let url = server.url(&format!("/api/html-preview-document/live?ticket={ticket}"));
    let mut page = reqwest::get(&url).await.unwrap();
    let policy = page.headers()["content-security-policy"].to_str().unwrap();
    assert!(policy.starts_with("sandbox allow-scripts; default-src 'none'"));

    let mut read = String::new();
    while !read.ends_with("<p>one") {
        read.push_str(std::str::from_utf8(&page.chunk().await.unwrap().unwrap()).unwrap());
    }
    server.write_html("chat", HtmlStreamEvent::Appended("<p>two".into()));
    assert_eq!(page.chunk().await.unwrap().unwrap(), "<p>two");
    server.write_html("chat", HtmlStreamEvent::Finished);
    assert_eq!(page.chunk().await.unwrap(), None);

    let again = reqwest::get(&url).await.unwrap();
    assert_eq!(again.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_live_ticket_needs_the_call_that_is_writing() {
    let server = Server::start().await;
    server.write_html("chat", started());
    for (chat, call, expected) in [
        ("chat", "toolu_2", StatusCode::NOT_FOUND),
        ("other", "toolu_1", StatusCode::NOT_FOUND),
        ("chat", "a.b", StatusCode::BAD_REQUEST),
    ] {
        assert_eq!(
            server.live_ticket(chat, call).await.0,
            expected,
            "{chat} {call}"
        );
    }
}

#[tokio::test]
async fn turning_the_setting_changes_it_for_every_client() {
    let server = Server::start().await;
    let mut events = server.ctx.core.broadcast.subscribe();
    assert_eq!(server.preview_status("chat").await["enabled"], false);

    server.set_auto_previews(true).await;
    let event = serde_json::to_value(events.recv().await.unwrap()).unwrap();
    assert_eq!(event, json!({ "type": "chat.html_previews_changed" }));
    assert_eq!(server.preview_status("chat").await["enabled"], true);
    server.set_auto_previews(false).await;
    assert_eq!(server.preview_status("chat").await["enabled"], false);
}
