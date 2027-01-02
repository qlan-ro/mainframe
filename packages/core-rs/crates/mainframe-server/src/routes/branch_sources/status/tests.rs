use crate::ctx::AppCtx;
use crate::routes::branch_sources::{Cloud, mounted};
use crate::routes::route_test_support::{create_chat, create_project, new_chat};
use axum::{body::Body, extract::ConnectInfo, http::StatusCode};
use mainframe_db::branch_sources::{self, Source};
use mainframe_runtime::auth::TokenPayload;
use serde_json::{Value, json};
use std::{net::SocketAddr, sync::Arc};
use tower::ServiceExt;
use wiremock::matchers::{body_json, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

struct Worker {
    ctx: Arc<AppCtx>,
    cloud: MockServer,
    project: String,
    chat: String,
}

fn share(audience: &str) -> Value {
    json!({"id":"share-1","projectId":"north","sourceId":"branch_a","ownerId":"m-1",
        "revision":3,"audience":audience,"membershipIds":["m-2"],"createdAt":"now"})
}

impl Worker {
    async fn start(name: &str) -> Self {
        let ctx = AppCtx::test_ctx();
        let project = create_project(&ctx, name).await.id;
        let chat = create_chat(&ctx, new_chat(&project)).await.id;
        let cloud = MockServer::start().await;
        Self {
            ctx,
            cloud,
            project,
            chat,
        }
    }

    fn client(&self) -> Cloud {
        Cloud::new(&self.cloud.uri()).unwrap()
    }

    async fn publish(&self) {
        let source = Source {
            source_id: "branch_a".into(),
            chat_id: self.chat.clone(),
            title: "Launch".into(),
            endpoint: self.client().endpoint,
            ticket: "issued".into(),
            prefix: "prefix".into(),
            count: 1,
        };
        let db = &self.ctx.core.db;
        db.call(move |db| branch_sources::register(db.connection(), &source))
            .await
            .unwrap();
    }

    async fn says(&self, status: u16, body: Value) {
        self.cloud.reset().await;
        Mock::given(method("POST"))
            .and(path("/v1/branch-source"))
            .and(body_json(
                json!({"action":"describe","sourceId":"branch_a","ticket":"issued"}),
            ))
            .respond_with(ResponseTemplate::new(status).set_body_json(body))
            .mount(&self.cloud)
            .await;
    }

    async fn get(&self, project: &str, from: [u8; 4], paired: bool) -> (StatusCode, Value) {
        let app = mounted(&self.ctx, Some(self.client())).with_state(Arc::clone(&self.ctx));
        let uri = format!(
            "/api/projects/{project}/branch-sources/{}/status",
            self.chat
        );
        let mut request = axum::http::Request::builder()
            .uri(uri)
            .header("host", "127.0.0.1:4000")
            .extension(ConnectInfo(SocketAddr::from((from, 5000))));
        if paired {
            request = request.extension(TokenPayload {
                device_id: "phone".into(),
                iat: 0,
                epoch: None,
                unproven: false,
            });
        }
        let response = app.oneshot(request.body(Body::empty()).unwrap()).await;
        let response = response.unwrap();
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), 1 << 20).await;
        let mut value: Value = serde_json::from_slice(&bytes.unwrap()).unwrap();
        (status, value["data"].take())
    }

    async fn status(&self) -> Value {
        let (status, data) = self.get(&self.project, [127, 0, 0, 1], false).await;
        assert_eq!(status, StatusCode::OK);
        data
    }
}

#[tokio::test]
async fn the_title_bar_learns_the_share_and_keeps_it_while_cloud_is_away() {
    let worker = Worker::start("share-status").await;
    let nobody = json!({"state":"none","checked":true});
    assert_eq!(worker.status().await, nobody);
    worker.publish().await;
    let unknown = json!({"state":"live","sourceId":"branch_a","checked":false});
    assert_eq!(worker.status().await, unknown, "Cloud was never reached");

    worker.says(200, json!({"data":share("selected")})).await;
    let known = json!({"state":"live","sourceId":"branch_a","checked":true,"share":
        {"shareId":"share-1","revision":3,"audience":"selected","membershipIds":["m-2"]}});
    assert_eq!(worker.status().await, known);

    worker.says(503, json!({})).await;
    let mut offline = known.clone();
    offline["checked"] = json!(false);
    assert_eq!(worker.status().await, offline);

    worker.says(404, json!({"code":"share_not_found"})).await;
    let mut gone = known.clone();
    gone["state"] = json!("stopped");
    assert_eq!(worker.status().await, gone, "ended from another device");
}

#[tokio::test]
async fn a_stopped_share_shows_as_stopped_without_asking_cloud() {
    let worker = Worker::start("share-stopped").await;
    worker.publish().await;
    let db = &worker.ctx.core.db;
    db.call(|db| branch_sources::end(db.connection(), "branch_a", "issued", None))
        .await
        .unwrap();
    let stopped = json!({"state":"stopped","sourceId":"branch_a","checked":true});
    assert_eq!(worker.status().await, stopped);
    assert!(worker.cloud.received_requests().await.unwrap().is_empty());
    db.call(|db| branch_sources::remove(db.connection(), "branch_a", "issued"))
        .await
        .unwrap();
    assert_eq!(worker.status().await["state"], "none");
}

#[tokio::test]
async fn only_this_worker_and_its_paired_devices_read_it_and_only_in_the_chats_project() {
    let worker = Worker::start("share-status-access").await;
    let other = create_project(&worker.ctx, "share-status-other").await.id;
    let remote = [192, 0, 2, 7];
    for (project, from, paired, want) in [
        (&worker.project, remote, false, StatusCode::UNAUTHORIZED),
        (&worker.project, remote, true, StatusCode::OK),
        (&other, remote, true, StatusCode::NOT_FOUND),
    ] {
        assert_eq!(worker.get(project, from, paired).await.0, want);
    }
}

#[tokio::test]
async fn a_specialist_session_is_blocked_before_the_title_is_listed() {
    let worker = Worker::start("specialist").await;
    let project = worker.project.clone();
    let chat = worker.chat.clone();
    worker
        .ctx
        .core
        .db
        .call(move |db| {
            db.project_bots.create(
                &project,
                &mainframe_types::project_bots::NewProjectBot {
                    name: "Finch".into(),
                    adapter_id: "claude".into(),
                    ..Default::default()
                },
            )?;
            let bot = db
                .project_bots
                .directory(&project)?
                .bots
                .into_iter()
                .find(|bot| bot.name == "Finch")
                .unwrap();
            db.project_bots.bind_conversation(&bot.id, &chat)?;
            Ok(())
        })
        .await
        .unwrap();
    assert_eq!(worker.status().await["state"], "blocked");
}
