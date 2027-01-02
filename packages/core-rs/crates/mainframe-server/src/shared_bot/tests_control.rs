use std::sync::atomic::Ordering;

use mainframe_types::adapter::{ControlBehavior, ControlRequest};

use super::sessions::id;
use super::*;
use crate::shared_bot::control::opaque;

const SECRET: &str = "cat ~/.ssh/id_rsa";

pub(super) fn bash(request_id: &str) -> ControlRequest {
    serde_json::from_value(json!({
        "requestId": request_id, "toolName": "Bash", "toolUseId": "toolu-b",
        "input": { "command": SECRET },
        "suggestions": [{"type": "addRules", "rules": [{"toolName": "Bash", "ruleContent": "cat *"}],
            "behavior": "allow", "destination": "session"}],
    }))
    .unwrap()
}

fn plan(request_id: &str) -> ControlRequest {
    serde_json::from_value(json!({
        "requestId": request_id, "toolName": "ExitPlanMode", "toolUseId": "toolu-p",
        "input": { "plan": SECRET }, "suggestions": [],
    }))
    .unwrap()
}

impl Worker {
    /// `ticket`'s member starts a `kind` conversation; returns its session and chat.
    async fn started(&self, ticket: &str, kind: &str) -> (String, String) {
        let session = id(self.ask(ticket, kind, "r1", "Tidy the repo").await);
        let [(chat, _)] = self.wait_for_sends(1).await.try_into().unwrap();
        (session, chat)
    }

    async fn decide(&self, ticket: &str, session: &str, permission: &str, decision: &str) -> u16 {
        let route = format!("POST /shared-bot/sessions/{session}/permission");
        let body = json!({ "permissionId": permission, "decision": decision });
        self.call(Some(ticket), &route, body).await.0.as_u16()
    }

    async fn stop(&self, ticket: &str, session: &str) -> (StatusCode, Value) {
        let route = format!("POST /shared-bot/sessions/{session}/stop");
        self.call(Some(ticket), &route, Value::Null).await
    }
}

#[tokio::test]
async fn review_is_private_to_the_initiator_and_expires_with_the_request() {
    let worker = Worker::start("shared-bot-review").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, grant("m-b")).await;
    let (session, chat) = worker.started("t-a", "direct").await;
    worker.live.sink(&chat).on_permission(bash("review-1"));
    worker
        .read_until("t-a", &session, |d| d["waiting"] == true)
        .await;
    let listing = "GET /shared-bot/sessions";
    let (_, listed) = worker.call(Some("t-b"), listing, Value::Null).await;
    assert_eq!(listed["data"][0]["waiting"], true, "{listed}");
    assert!(listed["data"][0].get("permission").is_none(), "{listed}");
    assert!(listed["data"][0].get("waitingReason").is_none());
    let (_, own) = worker.call(Some("t-a"), listing, Value::Null).await;
    assert_eq!(own["data"][0]["waitingReason"], "permission");
    assert!(!own.to_string().contains(SECRET));
    let ask = opaque(&chat, "review-1");
    let path = format!("GET /shared-bot/sessions/{session}/permission/{ask}");
    let review = |ticket| worker.call(Some(ticket), &path, Value::Null);
    let (peer, hidden) = review("t-b").await;
    assert_eq!(peer, StatusCode::FORBIDDEN);
    assert!(!hidden.to_string().contains(SECRET));
    let (status, shown) = review("t-a").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(shown["data"], json!({"command": SECRET}));
    assert_eq!(worker.decide("t-a", &session, &ask, "deny").await, 200);
    assert_eq!(review("t-a").await.0, StatusCode::CONFLICT);
}

#[tokio::test]
async fn only_the_initiator_answers_a_tool_request_once_and_peers_never_see_its_details() {
    let worker = Worker::start("shared-bot-permission").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, grant("m-b")).await;
    let (session, chat) = worker.started("t-a", "direct").await;
    worker.live.sink(&chat).on_permission(bash("perm-1"));

    let theirs = worker
        .read_until("t-b", &session, |d| d["waiting"] == true)
        .await;
    assert!(theirs.get("permission").is_none(), "{theirs}");
    let mine = worker
        .read_until("t-a", &session, |d| d["waiting"] == true)
        .await;
    let ask = opaque(&chat, "perm-1");
    assert_eq!(mine["permission"], json!({"id": ask, "toolName": "Bash"}));
    for (reader, seen) in [("peer", &theirs), ("initiator", &mine)] {
        for hidden in [SECRET, "perm-1", "toolu-b", "cat *", chat.as_str()] {
            assert!(!seen.to_string().contains(hidden), "{reader} saw {hidden}");
        }
    }

    assert_eq!(worker.decide("t-b", &session, &ask, "allow").await, 403);
    assert_eq!(
        worker.decide("t-a", &session, "unknown", "allow").await,
        409
    );
    assert_eq!(worker.decide("t-a", "missing", &ask, "allow").await, 404);
    assert_eq!(worker.decide("t-a", &session, &ask, "always").await, 400);
    assert!(worker.live.answers().is_empty());

    assert_eq!(worker.decide("t-a", &session, &ask, "allow").await, 200);
    assert_eq!(worker.decide("t-a", &session, &ask, "allow").await, 409);
    worker.live.sink(&chat).on_permission(bash("perm-2"));
    let next = opaque(&chat, "perm-2");
    assert_eq!(worker.decide("t-a", &session, &next, "deny").await, 200);
    let answers = worker.live.answers();
    let decided: Vec<_> = answers
        .iter()
        .map(|a| {
            (
                a.request_id.as_str(),
                &a.behavior,
                &a.updated_permissions,
                a.scope,
            )
        })
        .collect();
    assert_eq!(
        decided,
        [
            ("perm-1", &ControlBehavior::Allow, &None, None),
            ("perm-2", &ControlBehavior::Deny, &None, None),
        ]
    );
}

#[tokio::test]
async fn a_cancelled_or_special_request_cannot_be_answered_from_a_consult() {
    let worker = Worker::start("shared-bot-special").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    let (session, chat) = worker.started("t-a", "consult").await;
    let sink = worker.live.sink(&chat);
    sink.on_permission(bash("perm-1"));
    sink.on_permission_cancelled("perm-1");
    let expired = opaque(&chat, "perm-1");
    assert_eq!(worker.decide("t-a", &session, &expired, "allow").await, 409);

    sink.on_permission(plan("plan-1"));
    let read = worker
        .read_until("t-a", &session, |d| d["waiting"] == true)
        .await;
    assert!(read.get("permission").is_none(), "{read}");
    assert_eq!(read["waitingReason"], "plan");
    let special = opaque(&chat, "plan-1");
    assert_eq!(worker.decide("t-a", &session, &special, "allow").await, 409);
    assert!(worker.live.answers().is_empty());
}

#[tokio::test]
async fn a_member_stops_only_their_own_running_conversation() {
    let worker = Worker::start("shared-bot-stop").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, grant("m-b")).await;
    let (session, chat) = worker.started("t-a", "consult").await;
    worker.live.refuse_interrupt.store(true, Ordering::SeqCst);

    let (status, error) = worker.stop("t-b", &session).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{error}");
    assert_eq!(worker.stop("t-a", "missing").await.0, StatusCode::NOT_FOUND);
    let (status, error) = worker.stop("t-a", &session).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{error}");

    worker.live.refuse_interrupt.store(false, Ordering::SeqCst);
    assert_eq!(worker.stop("t-a", &session).await.0, StatusCode::OK);
    worker.live.end_turn(&chat, "interrupted");
    worker
        .read_until("t-a", &session, |d| d["running"] == false)
        .await;
    assert_eq!(worker.stop("t-a", &session).await.0, StatusCode::CONFLICT);
}

#[tokio::test]
async fn the_project_owner_stops_any_run_and_answers_only_their_own_requests() {
    let worker = Worker::start("shared-bot-owner-stop").await;
    worker.live.exit_on_kill.store(true, Ordering::SeqCst);
    let mut owner = grant("m-owner");
    owner["data"]["projectOwner"] = json!(true);
    worker.answer("t-owner", 200, owner).await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, grant("m-b")).await;
    let (session, chat) = worker.started("t-a", "consult").await;
    worker.live.sink(&chat).on_permission(bash("perm-1"));
    for (ticket, can_stop) in [("t-owner", true), ("t-a", true), ("t-b", false)] {
        let read = worker
            .read_until(ticket, &session, |d| d["waiting"] == true)
            .await;
        assert_eq!(read["canStop"], can_stop, "{ticket}");
        assert_eq!(read.get("permission").is_some(), ticket == "t-a");
    }
    let ask = opaque(&chat, "perm-1");
    let review = format!("GET /shared-bot/sessions/{session}/permission/{ask}");
    let (status, hidden) = worker.call(Some("t-owner"), &review, Value::Null).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert!(!hidden.to_string().contains(SECRET));
    assert_eq!(worker.decide("t-owner", &session, &ask, "allow").await, 403);
    assert_eq!(worker.stop("t-b", &session).await.0, StatusCode::FORBIDDEN);

    let (status, error) = worker.stop("t-owner", &session).await;
    assert_eq!(status, StatusCode::OK, "{error}");
    worker.live.end_turn(&chat, "interrupted");
    worker
        .read_until("t-b", &session, |d| {
            d["running"] == false && d["waiting"] == false
        })
        .await;
    assert!(worker.live.answers().is_empty());
}

/// The bot's agent could otherwise reach every member's conversation: they are
/// all ordinary chats of one project.
#[tokio::test]
async fn a_shared_bots_agent_only_gets_the_tools_of_its_own_conversation() {
    let worker = Worker::start("shared-bot-tools").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, grant("m-b")).await;
    let (_, chat) = worker.started("t-a", "direct").await;
    worker.ask("t-b", "direct", "r1", SECRET).await;
    let sends = worker.wait_for_sends(2).await;
    let peer = sends[1].0.clone();
    assert_ne!(chat, peer);
    let chats = worker.chat_count().await;
    let orchestration = &worker.client.ctx.chat.orchestration;
    let launch = orchestration.issue_launch(&chat, "sess").await;
    assert!(!launch.system_prompt.contains("delegate_task"));
    let token = launch.token;
    let mcp = async |method: &str, params: Value| {
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let request = worker.client.request("POST /mcp");
        let request = request.bearer_auth(token.expose()).json(&body);
        request.send().await.unwrap().json::<Value>().await.unwrap()["result"].take()
    };

    let listed = mcp("tools/list", json!({})).await;
    let listed = listed["tools"].as_array().unwrap();
    let names: Vec<_> = listed.iter().map(|t| t["name"].as_str().unwrap()).collect();
    let own = ["capabilities", "html_render"];
    let drafts = ["artifact_create", "artifact_read", "artifact_update"];
    assert_eq!(names, [&own[..], &drafts[..]].concat());
    for (name, arguments) in [
        ("chat_list", json!({})),
        ("chat_read", json!({"chatId": peer})),
        ("chat_wait", json!({"chatId": peer})),
        ("chat_send", json!({"chatId": peer, "message": "Hi"})),
        ("chat_interrupt", json!({"chatId": peer})),
        ("chat_launch", json!({})),
        ("delegate_task", json!({"task": "Run the tests"})),
        ("task_status", json!({"taskId": "t"})),
        ("task_cancel", json!({"taskId": "t"})),
        (
            "handoff_propose",
            json!({"specialist": "Finch", "question": "Q"}),
        ),
        ("chat_move_propose", json!({"reason": "R"})),
    ] {
        let refused = mcp("tools/call", json!({"name": name, "arguments": arguments})).await;
        assert_eq!(refused["isError"], true, "{name}: {refused}");
        let text = refused["content"][0]["text"].as_str().unwrap();
        assert!(text.contains("shared bot"), "{name}: {text}");
        assert!(!text.contains(SECRET), "{name}: {text}");
    }
    assert_eq!(worker.chat_count().await, chats);
    assert_eq!(worker.live.sent().len(), 2);
    assert!(worker.live.turn_running(&peer));

    for (name, arguments) in [
        ("capabilities", json!({})),
        ("html_render", json!({"html": "<p>Plan</p>"})),
    ] {
        let params = json!({"name": name, "arguments": arguments,
            "_meta": {"claudecode/toolUseId": "toolu-1"}});
        let ran = mcp("tools/call", params).await;
        assert_eq!(ran["isError"], false, "{name}: {ran}");
    }
}
