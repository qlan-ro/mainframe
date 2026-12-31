//! Home hands one explicit text to a project coordinator: only that text
//! and the project's own instructions reach the new project chat, once.

use std::sync::Arc;

use reqwest::StatusCode;
use serde_json::json;

use super::Bots;
use crate::chat_test_support::StubAdapter;
use crate::external_mcp::test_support::Refresh;

const ROUTE: &str = "POST /api/my-work/handoffs";

impl Bots {
    async fn assistant(&self) -> String {
        let directory = self.client.data("GET /api/my-work", "").await;
        let id = directory["bots"][0]["id"].as_str().unwrap().to_owned();
        let route = format!("POST /api/my-work/{id}/conversation");
        let chat = self.client.data(&route, json!({})).await;
        chat["id"].as_str().unwrap().to_owned()
    }
}

#[tokio::test]
async fn only_the_explicit_text_reaches_one_coordinator_chat() {
    let bots = Bots::start("handoff-narrow").await;
    let assistant = bots.assistant().await;
    let route = format!("PUT {}/instructions", bots.base);
    let rules = json!({ "revision": 0, "projectInstructions": "Use British English.", "myInstructions": "Be brief." });
    bots.client.data(&route, &rules).await;
    let manager = &bots.client.ctx.chat.chat_manager;
    manager
        .send_message(&assistant, "Dentist on Friday", None, None)
        .await
        .unwrap();
    let body = json!({ "requestId": "h1", "homeChatId": assistant, "projectId": bots.project,
        "mode": "delegate", "text": "Find the brand assets" });
    let response = bots.client.data(ROUTE, &body).await;
    let child = response["chatId"].as_str().unwrap();
    assert_eq!(bots.client.data(ROUTE, &body).await, response);
    let mut changed = body.clone();
    changed["text"] = json!("Something else");
    assert_eq!(
        bots.client.send(ROUTE, &changed).await.0,
        StatusCode::CONFLICT
    );

    let [sent] = bots.sent_to(child).try_into().unwrap();
    assert!(
        sent.starts_with("<mainframe-bot-instructions bot=\"Coordinator\">"),
        "{sent}"
    );
    assert!(sent.contains("Use British English."), "{sent}");
    assert!(sent.ends_with("\n\nFind the brand assets"), "{sent}");
    for private in ["Dentist", "Be brief", "Personal assistant"] {
        assert!(!sent.contains(private), "{sent}");
    }
    let chat = bots
        .client
        .data(&format!("GET /api/chats/{child}"), "")
        .await;
    assert_eq!(chat["projectId"], json!(bots.project));

    let list = format!("GET /api/my-work/handoffs?homeChatId={assistant}");
    let rows = bots.client.data(&list, "").await;
    assert_eq!(
        rows,
        json!([{ "projectId": bots.project, "projectName": "mf-route-project-handoff-narrow", "botName": "Coordinator",
            "chatId": child, "mode": "delegate", "text": "Find the brand assets" }])
    );

    let mut team = body.clone();
    team["requestId"] = json!("h2");
    team["projectInstructions"] = json!("Team rule.");
    team["projectKnowledge"] = json!(["Use navy."]);
    let shared = bots.client.data(ROUTE, &team).await;
    let sent = bots.sent_to(shared["chatId"].as_str().unwrap()).pop();
    let sent = sent.unwrap();
    assert!(
        sent.contains("Team rule.") && sent.contains("- Use navy."),
        "{sent}"
    );
    assert!(!sent.contains("British"), "{sent}");
}

#[tokio::test]
async fn refuses_a_stale_target_or_assistant_before_creating_a_chat() {
    let bots = Bots::start("handoff-refused").await;
    let assistant = bots.assistant().await;
    let home = bots.home().await;
    let before = bots.chat_count().await;
    let request = |home: &str, project: &str, text: &str| json!({ "requestId": "r", "homeChatId": home, "projectId": project, "mode": "ask", "text": text });
    for (body, code) in [
        (request(&assistant, "missing", "Hi"), StatusCode::NOT_FOUND),
        (
            request(&assistant, "mainframe-no-project", "Hi"),
            StatusCode::NOT_FOUND,
        ),
        (request(&home, &bots.project, "Hi"), StatusCode::CONFLICT),
        (request("gone", &bots.project, "Hi"), StatusCode::CONFLICT),
        (
            request(&assistant, &bots.project, "  "),
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let (status, error) = bots.client.send(ROUTE, &body).await;
        assert_eq!(status, code, "{body} {error}");
    }
    let mut unknown = request(&assistant, &bots.project, "Hi");
    unknown["mode"] = json!("forward");
    assert!(bots.client.send(ROUTE, &unknown).await.0.is_client_error());
    assert_eq!(
        (bots.chat_count().await, bots.live.sent().len()),
        (before, 0)
    );
}

#[tokio::test]
async fn a_bot_without_a_provider_answers_on_the_first_installed_one() {
    let bots = Bots::with_adapter("bot-installed", StubAdapter::live("codex")).await;
    let registry = &bots.client.ctx.core.adapter_registry;
    registry.configure_refresh(Arc::new(Refresh));
    registry.seed_static_snapshots();
    registry.allow_refresh();
    registry.refresh_all().await;
    let chat = format!("GET /api/chats/{}", bots.home().await);
    assert_eq!(bots.client.data(&chat, "").await["adapterId"], "codex");
}
