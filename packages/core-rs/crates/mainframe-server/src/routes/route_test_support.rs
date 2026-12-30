//! Drives the mounted app over loopback HTTP, so a route test covers the path,
//! query and body parsing together with the handler.

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::ConnectInfo;
use mainframe_runtime::test_support::poll_until;
use mainframe_types::chat::{Chat, NewChat, Project};
use reqwest::{RequestBuilder, StatusCode};
use serde_json::{Value, json};
use tower::ServiceExt;

use crate::chat_test_support::StubAdapter;
use crate::ctx::AppCtx;

pub(crate) struct RouteClient {
    pub(crate) ctx: Arc<AppCtx>,
    base: String,
    http: reqwest::Client,
    server: tokio::task::JoinHandle<()>,
}

impl Drop for RouteClient {
    fn drop(&mut self) {
        self.server.abort();
    }
}

impl RouteClient {
    pub(crate) async fn start(ctx: Arc<AppCtx>) -> Self {
        let app = crate::http::build_app(Arc::clone(&ctx));
        Self::serve(ctx, app).await
    }

    pub(crate) async fn serve(ctx: Arc<AppCtx>, app: axum::Router) -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let service = app.into_make_service_with_connect_info::<SocketAddr>();
        let server = tokio::spawn(async move { axum::serve(listener, service).await.unwrap() });
        Self {
            ctx,
            base,
            http: reqwest::Client::new(),
            server,
        }
    }

    /// A daemon with one chat on the stub Claude adapter.
    pub(crate) async fn with_chat() -> (Self, Project, Chat) {
        let client = Self::start(AppCtx::test_ctx()).await;
        let project = create_project(&client.ctx, "default").await;
        let chat = create_chat(&client.ctx, new_chat(&project.id)).await;
        (client, project, chat)
    }

    /// `route` is `"METHOD /path"`.
    pub(crate) fn request(&self, route: &str) -> RequestBuilder {
        let (method, path) = route.split_once(' ').unwrap();
        let url = format!("{}{path}", self.base);
        self.http.request(method.parse().unwrap(), url)
    }

    pub(crate) async fn send(&self, route: &str, body: impl ToString) -> (StatusCode, Value) {
        let request = self
            .request(route)
            .header("content-type", "application/json");
        answer(request.body(body.to_string())).await
    }

    /// The `data` of a request that must succeed.
    pub(crate) async fn data(&self, route: &str, body: impl ToString) -> Value {
        let (status, mut envelope) = self.send(route, body).await;
        assert_eq!(status, StatusCode::OK, "{route}: {envelope}");
        assert_eq!(envelope["success"], true, "{route}");
        envelope["data"].take()
    }

    /// Each line of `cases` is `METHOD /path | body | error`, and `#` starts a
    /// comment. The whole refusal envelope must match.
    pub(crate) async fn assert_refused(&self, status: u16, cases: &str) {
        for case in cases.lines().map(str::trim) {
            if case.is_empty() || case.starts_with('#') {
                continue;
            }
            let [route, body, error] = case.splitn(3, '|').collect::<Vec<_>>()[..] else {
                panic!("not a refusal case: {case}");
            };
            let (got, envelope) = self.send(route.trim(), body.trim()).await;
            let expected = json!({ "success": false, "error": error.trim() });
            assert_eq!((got.as_u16(), envelope), (status, expected), "{case}");
        }
    }
}

/// Sends `route` and drops the request, as a lost connection does, once `underway`.
pub(crate) async fn send_and_disconnect(
    ctx: &Arc<AppCtx>,
    route: &str,
    body: Value,
    underway: impl Fn() -> bool,
) {
    let (method, path) = route.split_once(' ').unwrap();
    let request = axum::http::Request::builder()
        .method(method)
        .uri(path)
        .header("host", "127.0.0.1")
        .header("content-type", "application/json")
        .extension(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 5000))))
        .body(Body::from(body.to_string()))
        .unwrap();
    let app = crate::http::build_app(Arc::clone(ctx));
    let request = tokio::spawn(app.oneshot(request));
    let started = async || underway();
    poll_until(Duration::from_secs(10), Duration::from_millis(5), started)
        .await
        .unwrap_or_else(|_| panic!("{route} never got underway"));
    request.abort();
    assert!(request.await.unwrap_err().is_cancelled(), "{route}");
}

/// The status and JSON body of the answer; a body that isn't JSON is null.
pub(crate) async fn answer(request: RequestBuilder) -> (StatusCode, Value) {
    let response = request.send().await.unwrap();
    let status = response.status();
    let text = response.text().await.unwrap();
    (status, serde_json::from_str(&text).unwrap_or(Value::Null))
}

/// A project on a directory that exists, so its chats are not degraded.
pub(crate) async fn create_project(ctx: &AppCtx, name: &str) -> Project {
    let dir = std::env::temp_dir().join(format!("mf-route-project-{name}"));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.to_string_lossy().into_owned();
    let created = ctx.core.db.call(move |db| db.projects.create(&path, None));
    created.await.unwrap()
}

pub(crate) fn new_chat(project_id: &str) -> NewChat {
    NewChat {
        project_id: project_id.into(),
        adapter_id: "claude".into(),
        ..Default::default()
    }
}

/// A chat made by the real `ChatManager` on a stub adapter.
pub(crate) async fn create_chat(ctx: &AppCtx, chat: NewChat) -> Chat {
    let registry = &ctx.core.adapter_registry;
    if registry.get(&chat.adapter_id).is_none() {
        registry.register(StubAdapter::new(&chat.adapter_id, false));
    }
    ctx.chat.chat_manager.create_chat(chat).await.unwrap()
}
