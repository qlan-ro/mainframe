//! `chat_move_propose` over `/mcp`, and the user's decision over REST.

use super::tests::worker;
use crate::chat_test_support::StubAdapter;
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, create_project, new_chat};
use mainframe_types::chat::{Chat, NewChat, ProcessState};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};

const MOVE_ID: &str = "move_123456789012345678901";

/// A chat whose agent is mid-turn. Made in the store, so no in-memory chat
/// masks the running state.
struct Agent {
    client: RouteClient,
    chat: String,
    token: String,
}

impl Agent {
    async fn start(client: RouteClient, chat: NewChat) -> Self {
        let made = client.ctx.core.db.call(move |db| db.chats.create(&chat));
        let Chat { id: chat, .. } = made.await.unwrap();
        let launch = client
            .ctx
            .chat
            .orchestration
            .issue_launch(&chat, "sess")
            .await;
        let token = launch.token.expose().to_string();
        let agent = Self {
            client,
            chat,
            token,
        };
        agent.set_turn(ProcessState::Working).await;
        agent
    }

    async fn plain() -> Self {
        let client = RouteClient::start(AppCtx::test_ctx()).await;
        let registry = &client.ctx.core.adapter_registry;
        registry.register(StubAdapter::live("claude"));
        let project = create_project(&client.ctx, "suggested-move").await;
        Self::start(client, new_chat(&project.id)).await
    }

    async fn set_turn(&self, state: ProcessState) {
        self.patch(ChatPatch {
            process_state: Some(Some(state)),
            ..Default::default()
        })
        .await;
    }

    async fn patch(&self, patch: ChatPatch) {
        let id = self.chat.clone();
        let db = &self.client.ctx.core.db;
        db.call(move |db| db.chats.update(&id, &patch))
            .await
            .unwrap();
    }

    async fn sql(&self, sql: &'static str) {
        let id = self.chat.clone();
        let db = &self.client.ctx.core.db;
        db.call(move |db| Ok(db.connection().execute(sql, [&id])?))
            .await
            .unwrap();
    }

    async fn mcp(&self, method: &str, params: Value) -> Value {
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let request = self.client.request("POST /mcp").bearer_auth(&self.token);
        let response = request.json(&body).send().await.unwrap();
        response.json::<Value>().await.unwrap()["result"].take()
    }

    async fn propose(&self, args: Value) -> Value {
        let params = json!({ "name": "chat_move_propose", "arguments": args });
        self.mcp("tools/call", params).await
    }

    /// A recorded suggestion's id, with the agent's turn over.
    async fn suggested(&self) -> String {
        self.set_turn(ProcessState::Working).await;
        let result = self.propose(json!({ "reason": "Closing" })).await;
        self.set_turn(ProcessState::Idle).await;
        let id = result["structuredContent"]["requestId"].as_str();
        id.unwrap_or_else(|| panic!("{result}")).to_owned()
    }

    async fn refused(&self) -> String {
        let result = self.propose(json!({ "reason": "Closing" })).await;
        assert_eq!(result["isError"], true, "{result}");
        assert_eq!(self.requests().await, json!([]));
        result["content"][0]["text"].as_str().unwrap().to_owned()
    }

    async fn requests(&self) -> Value {
        let route = format!("GET /api/chats/{}/move/requests", self.chat);
        self.client.data(&route, "").await
    }

    async fn listed(&self) -> bool {
        let tools = self.mcp("tools/list", json!({})).await;
        let tools = tools["tools"].as_array().unwrap();
        assert!(tools.iter().any(|t| t["name"] == "delegate_task"));
        tools.iter().any(|t| t["name"] == "chat_move_propose")
    }

    async fn decide(&self, id: &str, decision: &str, body: Value) -> (u16, Value) {
        let route = format!(
            "POST /api/chats/{}/move/requests/{id}/{decision}",
            self.chat
        );
        let (status, body) = self.client.send(&route, body).await;
        (status.as_u16(), body)
    }
}

#[tokio::test]
async fn a_suggestion_waits_and_a_repeated_call_returns_it() {
    let agent = Agent::plain().await;
    assert!(agent.listed().await);
    let mut events = agent.client.ctx.core.broadcast.subscribe();
    let first = agent
        .propose(json!({
            "to": { "kind": "worker", "name": "Studio" },
            "reason": "The laptop is closing.",
            "nextStep": "Run the tests.",
        }))
        .await;
    let id = &first["structuredContent"]["requestId"];
    let expected = json!({ "requestId": id, "status": "pending",
        "note": "Waiting for the user. Nothing has moved. End your turn." });
    assert_eq!(first["structuredContent"], expected);
    let updated = |e: DaemonEvent| matches!(e, DaemonEvent::ChatUpdated { .. });
    assert!(std::iter::from_fn(|| events.try_recv().ok()).any(updated));

    let again = agent.propose(json!({ "reason": "Another reason" })).await;
    assert_eq!(again["structuredContent"], expected);
    let mut rows = agent.requests().await;
    assert!(rows[0]["createdAt"].take().is_string());
    assert_eq!(
        rows,
        json!([{ "id": id, "chatId": agent.chat, "createdAt": null, "decidedAt": null,
            "target": { "kind": "worker", "name": "Studio" }, "status": "pending",
            "reason": "The laptop is closing.", "nextStep": "Run the tests." }])
    );
}

#[tokio::test]
async fn a_decision_survives_a_reload_and_is_final() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().canonicalize().unwrap().join("repo");
    std::fs::create_dir(&path).unwrap();
    let (client, project) = worker(&path).await;
    let mut agent = Agent::start(client, new_chat(&project)).await;
    let id = agent.suggested().await;
    for _ in 0..2 {
        let (status, body) = agent.decide(&id, "decline", json!("")).await;
        assert_eq!((status, &body["data"]["status"]), (200, &json!("declined")));
    }

    agent.client = worker(&path).await.0;
    assert_eq!(agent.requests().await[0]["status"], "declined");
    let accept = agent.decide(&id, "accept", json!({ "moveId": MOVE_ID }));
    let (status, body) = accept.await;
    assert_eq!(status, 409);
    assert_eq!(body["error"], "This suggestion was declined.");
}

#[tokio::test]
async fn an_accept_names_its_move_and_a_retry_repeats_it() {
    let agent = Agent::plain().await;
    let id = agent.suggested().await;
    let accept = |link: &'static str| agent.decide(&id, "accept", json!({ "moveId": link }));
    assert_eq!(accept("short").await.0, 400);
    agent.set_turn(ProcessState::Working).await;
    assert_eq!(accept(MOVE_ID).await.0, 409);
    agent.set_turn(ProcessState::Idle).await;
    for _ in 0..2 {
        let (status, body) = accept(MOVE_ID).await;
        assert_eq!((status, &body["data"]["status"]), (200, &json!("accepted")));
    }
    assert_eq!(accept("other_12345678901234567890").await.0, 409);
    assert_eq!(agent.decide(&id, "decline", json!("")).await.0, 409);
    assert_eq!(agent.decide("missing", "decline", json!("")).await.0, 404);
}

#[tokio::test]
async fn a_message_withdraws_the_suggestion_for_good() {
    let agent = Agent::plain().await;
    let id = agent.suggested().await;
    let manager = &agent.client.ctx.chat.chat_manager;
    let sent = manager.send_message(&agent.chat, "Wait", None, None);
    sent.await.unwrap();
    assert_eq!(agent.requests().await[0]["status"], "withdrawn");
    let (status, body) = agent.decide(&id, "decline", json!("")).await;
    assert_eq!(status, 409);
    assert_eq!(body["error"], "A newer message withdrew this suggestion.");
}

#[tokio::test]
async fn a_bot_never_sees_the_tool_and_a_direct_call_is_refused() {
    let agent = Agent::plain().await;
    agent
        .sql(
            "INSERT INTO project_bots (id, project_id, name, instructions, adapter_id, chat_id,
             coordinator, created_at)
             SELECT 'b1', project_id, 'Finch', '', 'claude', id, 0, 'now' FROM chats WHERE id = ?",
        )
        .await;
    assert!(!agent.listed().await);
    let refusal = agent.refused().await;
    assert!(
        refusal.contains("Bot conversations stay on their worker."),
        "{refusal}"
    );
}

#[tokio::test]
async fn chats_that_cannot_move_cannot_suggest_it() {
    let cases = [
        (
            "UPDATE chats SET temporary = 1 WHERE id = ?",
            "Only a private coding session can move.",
        ),
        (
            "UPDATE chats SET status = 'archived' WHERE id = ?",
            "Only a private coding session can move.",
        ),
        (
            "UPDATE chats SET project_id = 'mainframe-no-project' WHERE id = ?",
            "Only a private coding session can move.",
        ),
        (
            "INSERT INTO session_moves (chat_id, move_id, worker_id, project_id, fingerprint,
             committed_at) VALUES (?, 'm', 'w', 'p', 'f', 'now')",
            "This session already moved.",
        ),
    ];
    for (sql, reason) in cases {
        let agent = Agent::plain().await;
        agent.sql(sql).await;
        let refusal = agent.refused().await;
        assert!(refusal.contains(reason), "{sql}: {refusal}");
    }
}
