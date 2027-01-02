//! `/shared-bot` against a mocked Cloud and the live stub provider.

use std::sync::Arc;

use reqwest::{StatusCode, Url};
use serde_json::{Value, json};
use wiremock::matchers::{body_json, body_partial_json, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::SharedBotConfig;
use crate::chat_test_support::{LiveStub, StubAdapter};
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, answer, create_project};

#[path = "tests_control.rs"]
mod control;
#[path = "tests_edits.rs"]
mod edits;
#[path = "tests_ended.rs"]
mod ended;
#[path = "tests_limits.rs"]
mod limits;
#[path = "tests_revisions.rs"]
mod revisions;
#[path = "tests_rows.rs"]
mod rows;
#[path = "tests_sessions.rs"]
mod sessions;

const CHECK: &str = "/v1/bot-access/check";

const STANDING: &str = "/v1/bot-access/standing";

struct Worker {
    client: RouteClient,
    live: Arc<LiveStub>,
    cloud: MockServer,
}

fn grant(member: &str) -> Value {
    json!({"data": {
        "active": true,
        "membershipId": member,
        "bot": {"id": "bot-1", "projectId": "cloud-1", "workerId": "worker-1",
            "name": "Shared Designer", "instructions": "Design landing pages.",
            "audienceRevision": 1, "adapterId": "claude", "model": null,
            "skills": ["brand-review", "copy-edit"]},
        "projectInstructions": "Use the Northwind palette.",
        "projectKnowledge": ["Launch buttons are navy."]
    }})
}

impl Worker {
    async fn start(name: &str) -> Self {
        let ctx = AppCtx::test_ctx();
        let adapter = StubAdapter::live("claude");
        let live = adapter.live.clone().unwrap();
        ctx.core.adapter_registry.register(adapter);
        let project = create_project(&ctx, name).await;
        Self::serve(ctx, live, MockServer::start().await, project.id).await
    }

    async fn serve(
        ctx: Arc<AppCtx>,
        live: Arc<LiveStub>,
        cloud: MockServer,
        project_id: String,
    ) -> Self {
        let config = SharedBotConfig {
            bot_id: "bot-1".into(),
            cloud_project_id: "cloud-1".into(),
            worker_id: "worker-1".into(),
            cloud_url: Url::parse(&cloud.uri()).unwrap(),
            project_id,
        };
        let app = crate::http::build_app_with(Arc::clone(&ctx), Some(config));
        let client = RouteClient::serve(ctx, app).await;
        Self {
            client,
            live,
            cloud,
        }
    }

    /// Cloud answers `ticket` with `answer`.
    async fn answer(&self, ticket: &str, status: u16, answer: Value) {
        Mock::given(method("POST"))
            .and(path(CHECK))
            .and(body_partial_json(json!({ "ticket": ticket })))
            .respond_with(ResponseTemplate::new(status).set_body_json(answer))
            .mount(&self.cloud)
            .await;
    }

    async fn call(&self, ticket: Option<&str>, route: &str, body: Value) -> (StatusCode, Value) {
        let mut request = self.client.request(route);
        if let Some(ticket) = ticket {
            request = request.bearer_auth(ticket);
        }
        if !body.is_null() {
            request = request.json(&body);
        }
        answer(request).await
    }

    async fn ask(
        &self,
        ticket: &str,
        kind: &str,
        request: &str,
        question: &str,
    ) -> (StatusCode, Value) {
        let body = json!({ "kind": kind, "requestId": request, "question": question, "audienceRevision": 1 });
        self.call(Some(ticket), "POST /shared-bot/messages", body)
            .await
    }

    async fn chat_count(&self) -> i64 {
        let count = self.client.ctx.core.db.call(|db| {
            Ok(db
                .connection()
                .query_row("SELECT COUNT(*) FROM chats", [], |row| row.get(0))?)
        });
        count.await.unwrap()
    }
}

/// Cloud's answers for the tickets the access test presents.
fn refusals() -> Vec<(&'static str, u16, Value)> {
    let changed = |pointer: &str, value: Value| {
        let mut answer = grant("m-a");
        *answer.pointer_mut(pointer).unwrap() = value;
        answer
    };
    let mut no_knowledge = grant("m-a");
    no_knowledge["data"]
        .as_object_mut()
        .unwrap()
        .remove("projectKnowledge");
    vec![
        ("unknown", 404, json!({"error": "not found"})),
        ("ended", 200, json!({"data": {"active": false}})),
        ("broken", 500, json!({})),
        ("other-bot", 200, changed("/data/bot/id", json!("bot-2"))),
        (
            "other-worker",
            200,
            changed("/data/bot/workerId", json!("worker-2")),
        ),
        ("no-knowledge", 200, no_knowledge),
        ("null-skills", 200, changed("/data/bot/skills", json!(null))),
        (
            "bad-skill",
            200,
            changed("/data/bot/skills", json!(["one\nline"])),
        ),
        ("no-member", 200, changed("/data/membershipId", json!(""))),
        (
            "other-provider",
            200,
            changed("/data/bot/adapterId", json!("missing")),
        ),
    ]
}

#[tokio::test]
async fn every_call_is_checked_with_cloud_and_anything_but_a_matching_grant_is_refused() {
    let worker = Worker::start("shared-bot-access").await;
    for (ticket, status, cloud) in refusals() {
        worker.answer(ticket, status, cloud).await;
    }
    for (ticket, expected) in [
        (None, 401),
        (Some("bad ticket"), 401),
        (Some("unknown"), 401),
        (Some("ended"), 403),
        (Some("broken"), 503),
        (Some("other-bot"), 503),
        (Some("other-worker"), 503),
        (Some("no-knowledge"), 503),
        (Some("null-skills"), 503),
        (Some("bad-skill"), 503),
        (Some("no-member"), 503),
    ] {
        for route in ["GET /shared-bot/sessions", "GET /shared-bot/sessions/x"] {
            let (status, _) = worker.call(ticket, route, Value::Null).await;
            assert_eq!(status.as_u16(), expected, "{ticket:?} {route}");
        }
        let answer = json!({"permissionId": "p", "decision": "allow"});
        for (route, body) in [
            (
                "POST /shared-bot/messages",
                json!({"kind": "direct", "requestId": "r1", "question": "Hi", "audienceRevision": 1}),
            ),
            ("POST /shared-bot/sessions/x/stop", Value::Null),
            ("POST /shared-bot/sessions/x/permission", answer),
        ] {
            let (status, _) = worker.call(ticket, route, body).await;
            assert_eq!(status.as_u16(), expected, "{ticket:?} {route}");
        }
    }
    let mut no_skills = grant("m-a");
    no_skills["data"]["bot"]
        .as_object_mut()
        .unwrap()
        .remove("skills");
    worker.answer("no-skills", 200, no_skills).await;
    let (status, _) = worker
        .call(Some("no-skills"), "GET /shared-bot/sessions", Value::Null)
        .await;
    assert_eq!(status, StatusCode::OK, "a grant from before skills");
    let (status, error) = worker.ask("other-provider", "direct", "r1", "Hi").await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{error}");
    assert!(error["error"].as_str().unwrap().contains("provider"));
    assert_eq!(
        (worker.chat_count().await, worker.live.sent().len()),
        (0, 0)
    );
}

#[tokio::test]
async fn cloud_hears_this_workers_bot_project_and_the_ticket() {
    let worker = Worker::start("shared-bot-check-body").await;
    let expected =
        json!({"projectId": "cloud-1", "workerId": "worker-1", "botId": "bot-1", "ticket": "t-a"});
    Mock::given(method("POST"))
        .and(path(CHECK))
        .and(body_json(expected))
        .respond_with(ResponseTemplate::new(200).set_body_json(grant("m-a")))
        .expect(2)
        .mount(&worker.cloud)
        .await;
    for _ in 0..2 {
        let (status, body) = worker
            .call(Some("t-a"), "GET /shared-bot/sessions", Value::Null)
            .await;
        assert_eq!((status, &body["data"]), (StatusCode::OK, &json!([])));
    }
}

#[tokio::test]
async fn an_unconfigured_daemon_has_no_shared_bot_routes() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let (status, _) = client.send("GET /shared-bot/sessions", "").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[test]
fn configuration_needs_every_variable_and_an_https_cloud() {
    let full = [
        ("MAINFRAME_SHARED_BOT_ID", "bot-1"),
        ("MAINFRAME_WORKER_PROJECT_ID", "cloud-1"),
        ("MAINFRAME_WORKER_ID", "worker-1"),
        ("MAINFRAME_CLOUD_URL", "https://cloud.example"),
        ("MAINFRAME_SHARED_PROJECT_ID", "local-1"),
    ];
    let parse = |overrides: &[(&str, Option<&str>)]| {
        SharedBotConfig::from_vars(
            |name| match overrides.iter().find(|(key, _)| *key == name) {
                Some((_, value)) => value.map(str::to_owned),
                None => full
                    .iter()
                    .find(|(key, _)| *key == name)
                    .map(|(_, v)| (*v).to_owned()),
            },
        )
    };
    let none: Vec<(&str, Option<&str>)> = full.iter().map(|(key, _)| (*key, None)).collect();
    assert_eq!(parse(&none), Ok(None));
    assert_eq!(
        parse(&[
            ("MAINFRAME_SHARED_BOT_ID", None),
            ("MAINFRAME_SHARED_PROJECT_ID", None)
        ]),
        Ok(None)
    );
    assert!(parse(&[("MAINFRAME_WORKSPACE_ID", Some("private"))]).is_err());
    let config = parse(&[]).unwrap().unwrap();
    assert_eq!(
        (config.bot_id.as_str(), config.project_id.as_str()),
        ("bot-1", "local-1")
    );
    for (name, value, ok) in [
        ("missing", ("MAINFRAME_WORKER_ID", None), false),
        ("blank", ("MAINFRAME_SHARED_BOT_ID", Some(" ")), false),
        (
            "plain http",
            ("MAINFRAME_CLOUD_URL", Some("http://cloud.example")),
            false,
        ),
        ("not a url", ("MAINFRAME_CLOUD_URL", Some("cloud")), false),
        (
            "local test service",
            ("MAINFRAME_CLOUD_URL", Some("http://127.0.0.1:8080")),
            true,
        ),
    ] {
        assert_eq!(parse(&[value]).is_ok(), ok, "{name}");
    }
}
