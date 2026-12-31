//! J09 over `/mcp` and REST: Home's coordinator proposes, nothing runs until
//! the member approves once, and a decline or Manual delegation runs nothing.

use mainframe_types::chat::{NewChat, ProcessState};
use mainframe_types::chat_patch::ChatPatch;

use super::*;

#[path = "project_bot_agent_access_tests.rs"]
mod agent_access;
#[path = "project_bot_remote_handoffs_tests.rs"]
mod remote;
#[path = "project_bot_waiting_tests.rs"]
mod waiting;

impl Bots {
    async fn delegate(&self, previous: &str, next: &str) -> (StatusCode, Value) {
        let route = format!("PUT {}/delegation", self.base);
        let body = json!({ "previous": previous, "next": next });
        self.client.send(&route, body).await
    }

    /// `bot`'s conversation in a running turn, and its credential. Made in
    /// the store, so no in-memory chat masks the running state.
    pub(super) async fn working(&self, bot: &str) -> (String, String) {
        let (bot, project) = (bot.to_owned(), self.project.clone());
        let chat = self.client.ctx.core.db.call(move |db| {
            let chat = db.chats.create(&NewChat {
                project_id: project,
                adapter_id: "claude".into(),
                ..Default::default()
            })?;
            let working = ChatPatch {
                process_state: Some(Some(ProcessState::Working)),
                ..Default::default()
            };
            db.chats.update(&chat.id, &working)?;
            db.project_bots.bind_conversation(&bot, &chat.id)
        });
        let chat = chat.await.unwrap();
        let token = self
            .client
            .ctx
            .chat
            .orchestration
            .issue_launch(&chat, "sess")
            .await
            .token;
        (chat, token.expose().to_string())
    }

    async fn mcp(&self, token: &str, method: &str, params: Value) -> Value {
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let request = self.client.request("POST /mcp").bearer_auth(token);
        let response = request.json(&body).send().await.unwrap();
        response.json::<Value>().await.unwrap()["result"].take()
    }

    pub(super) async fn propose(&self, token: &str, specialist: &str, question: &str) -> Value {
        let args = json!({ "specialist": specialist, "question": question });
        let params = json!({ "name": "handoff_propose", "arguments": args });
        self.mcp(token, "tools/call", params).await
    }

    pub(super) async fn decide(&self, home: &str, id: &str, decision: &str) -> (StatusCode, Value) {
        let route = format!("POST {}/handoffs/{id}/{decision}", self.base);
        self.client
            .send(&route, json!({ "homeChatId": home }))
            .await
    }

    /// Approves `id` as a worker does that stops before the consult starts.
    async fn approve_only(&self, id: &str) {
        let id = id.to_owned();
        let db = &self.client.ctx.core.db;
        let approved = db.call(move |db| {
            db.project_bots
                .decide_handoff(&id, mainframe_db::HandoffStatus::Approved)
        });
        approved.await.unwrap();
    }

    pub(super) async fn handoffs(&self, home: &str) -> Value {
        let route = format!("GET {}/handoffs?homeChatId={home}", self.base);
        self.client.data(&route, "").await
    }
}

fn refused(result: &Value, reason: &str) {
    assert_eq!(result["isError"], true, "{result}");
    let text = result["content"][0]["text"].as_str().unwrap();
    assert!(text.contains(reason), "{text}");
}

fn listed(tools: &Value) -> bool {
    let names = tools["tools"].as_array().unwrap();
    let has = |name: &str| names.iter().any(|t| t["name"] == name);
    assert!(has("delegate_task") && has("chat_launch"), "private bots");
    has("handoff_propose")
}

#[tokio::test]
async fn a_proposal_runs_only_after_one_approval_and_retries_reuse_it() {
    let bots = Bots::start("handoff-approve").await;
    let coordinator = bots.coordinator().await;
    let finch = bots.finch().await;
    let (home, token) = bots.working(&coordinator).await;
    let (direct, direct_token) = bots.working(&finch).await;
    let chats = bots.chat_count().await;
    assert!(listed(&bots.mcp(&token, "tools/list", json!({})).await));
    assert!(!listed(
        &bots.mcp(&direct_token, "tools/list", json!({})).await
    ));

    let first = bots
        .propose(&token, "finch", "Check the launch dates")
        .await;
    let again = bots
        .propose(&token, "Finch", "Check the launch dates")
        .await;
    let id = first["structuredContent"]["proposalId"].as_str().unwrap();
    assert_eq!(again["structuredContent"]["proposalId"], id);
    let pending = json!([{ "id": id, "botId": finch, "name": "Finch", "face": "nova",
        "question": "Check the launch dates", "status": "pending", "chatId": null }]);
    assert_eq!(bots.handoffs(&home).await, pending);
    assert_eq!(
        (bots.chat_count().await, bots.live.sent().len()),
        (chats, 0)
    );

    let approved = bots
        .client
        .data(
            &format!("POST {}/handoffs/{id}/approve", bots.base),
            json!({ "homeChatId": home, "messageId": "m4", "projectInstructions": "Team rule.", "projectKnowledge": ["Use navy."] }),
        )
        .await;
    let retried = bots.decide(&home, id, "approve").await.1["data"].take();
    let child = approved["chatId"].as_str().unwrap();
    assert_eq!(
        (approved["status"].as_str(), &retried),
        (Some("approved"), &approved)
    );
    assert_ne!(child, direct);
    let [asked] = bots.sent_to(child).try_into().unwrap();
    assert!(
        asked.contains("Project instructions:\nTeam rule.") && asked.contains("- Use navy."),
        "{asked}"
    );
    assert_eq!(bots.live.sent().len(), 1);
    let consults = bots
        .client
        .data(&format!("GET {}/consults?homeChatId={home}", bots.base), "")
        .await;
    assert_eq!(consults[0]["chatId"], child);
    assert_eq!(consults[0]["question"], "Check the launch dates");
    assert_eq!(
        (&approved["messageId"], &consults[0]["messageId"]),
        (&json!("m4"), &json!("m4"))
    );
    assert_eq!(
        bots.decide(&home, id, "decline").await.0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        bots.decide(&direct, id, "approve").await.0,
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn declined_refused_and_misaddressed_proposals_run_nothing() {
    let bots = Bots::start("handoff-decline").await;
    let coordinator = bots.directory().await["bots"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let finch = bots.finch().await;
    let (home, token) = bots.working(&coordinator).await;
    let (_, direct_token) = bots.working(&finch).await;

    let unknown = bots.propose(&token, "Wren", "Q").await;
    refused(&unknown, "Choose one of: Finch.");
    let outsider = bots.propose(&direct_token, "Finch", "Q").await;
    refused(&outsider, "Only the coordinator");

    let proposed = bots.propose(&token, "Finch", "Check the dates").await;
    let id = proposed["structuredContent"]["proposalId"]
        .as_str()
        .unwrap();
    for _ in 0..2 {
        let (status, body) = bots.decide(&home, id, "decline").await;
        assert_eq!(
            (status, &body["data"]["status"]),
            (StatusCode::OK, &json!("declined"))
        );
    }
    assert_eq!(
        bots.decide(&home, id, "approve").await.0,
        StatusCode::CONFLICT
    );
    assert_eq!(bots.handoffs(&home).await[0]["status"], "declined");
    assert_eq!(bots.live.sent().len(), 0);
}

#[tokio::test]
async fn an_approved_handoff_that_never_started_can_be_declined() {
    let bots = Bots::start("handoff-unstarted").await;
    let (coordinator, _) = (bots.coordinator().await, bots.finch().await);
    let (home, token) = bots.working(&coordinator).await;
    let proposed = bots.propose(&token, "Finch", "Check the dates").await;
    let id = proposed["structuredContent"]["proposalId"]
        .as_str()
        .unwrap();
    bots.approve_only(id).await;
    let (status, declined) = bots.decide(&home, id, "decline").await;
    assert_eq!(
        (status, &declined["data"]["status"]),
        (StatusCode::OK, &json!("declined"))
    );
    let (status, _) = bots.decide(&home, id, "approve").await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(bots.live.sent().len(), 0);
}

#[tokio::test]
async fn removing_a_bot_declines_what_was_proposed_to_it() {
    let bots = Bots::start("handoff-removed").await;
    let (coordinator, finch) = (bots.coordinator().await, bots.finch().await);
    let (home, token) = bots.working(&coordinator).await;
    bots.propose(&token, "Finch", "Check the dates").await;
    for (question, started) in [("Never started", false), ("Started", true)] {
        let proposed = bots.propose(&token, "Finch", question).await;
        let id = proposed["structuredContent"]["proposalId"]
            .as_str()
            .unwrap();
        if started {
            assert_eq!(bots.decide(&home, id, "approve").await.0, StatusCode::OK);
        } else {
            bots.approve_only(id).await;
        }
    }
    let remove = format!("DELETE {}/{finch}", bots.base);
    bots.client.data(&remove, "").await;
    let handoffs = bots.handoffs(&home).await;
    let statuses: Vec<_> = (0..3).map(|i| &handoffs[i]["status"]).collect();
    assert_eq!(statuses, ["declined", "declined", "approved"]);
    let late = bots.propose(&token, "Finch", "Draft the copy").await;
    refused(&late, "no private specialists");
}

#[tokio::test]
async fn manual_delegation_blocks_every_proposal_but_not_a_direct_request() {
    let bots = Bots::start("handoff-manual-later").await;
    let coordinator = bots.directory().await["bots"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let finch = bots.finch().await;
    let (home, token) = bots.working(&coordinator).await;
    let proposed = bots.propose(&token, "Finch", "Check the dates").await;
    let id = proposed["structuredContent"]["proposalId"]
        .as_str()
        .unwrap();
    let (status, saved) = bots.delegate("ask", "manual").await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(
        (&saved["data"]["id"], &saved["data"]["delegation"]),
        (&json!(coordinator), &json!("manual"))
    );
    assert_eq!(
        bots.delegate("ask", "ask").await.0,
        StatusCode::CONFLICT,
        "a stale save"
    );
    let late = bots.propose(&token, "Finch", "Draft the copy").await;
    refused(&late, "Delegation is set to Manual in this project");

    let (status, refused) = bots.decide(&home, id, "approve").await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(
        refused["error"],
        "Delegation is set to Manual in this project. Nothing was sent. Decline this proposal \
         or ask Finch directly."
    );
    assert_eq!(bots.handoffs(&home).await[0]["status"], "pending");
    assert_eq!(bots.live.sent().len(), 0);

    let (status, asked) = bots
        .consult(&finch, &home, "direct", "Check the dates")
        .await;
    assert_eq!(status, StatusCode::OK, "{asked}");
    assert_eq!(bots.live.sent().len(), 1);
    let (status, declined) = bots.decide(&home, id, "decline").await;
    assert_eq!(
        (status, &declined["data"]["status"]),
        (StatusCode::OK, &json!("declined"))
    );
}
