mod config;
mod document;
mod http;
mod impostor;
mod queue;
mod socket;
mod streams;

use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Json;
use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Request, State};
use axum::response::Response;
use axum::routing::{get, post};
use hyper_util::rt::TokioIo;
use mainframe_runtime::auth::gateway_key::GatewayKey;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, UnixListener};

use super::*;

pub(super) const TICKET: &str = "ticket-james_01";
pub(super) const DAEMON_KEY: &str =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

#[derive(Default)]
pub(super) struct Cloud {
    pub(super) active: HashSet<String>,
    pub(super) broken: bool,
    pub(super) checks: Vec<Value>,
    pub(super) enrolled: Vec<Value>,
}

#[derive(Default)]
pub(super) struct Daemon {
    pub(super) seen: Vec<Value>,
}

pub(super) struct Harness {
    pub(super) url: String,
    pub(super) address: std::net::SocketAddr,
    pub(super) cloud: Arc<Mutex<Cloud>>,
    pub(super) daemon: Arc<Mutex<Daemon>>,
    _run: tempfile::TempDir,
}

async fn serve(router: Router) -> std::net::SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    address
}

async fn check(State(cloud): State<Arc<Mutex<Cloud>>>, Json(body): Json<Value>) -> Response {
    let mut cloud = cloud.lock().unwrap();
    cloud.checks.push(body.clone());
    if cloud.broken {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let active = cloud
        .active
        .contains(body["ticket"].as_str().unwrap_or_default());
    Json(json!({ "data": { "active": active } })).into_response()
}

async fn enroll(State(cloud): State<Arc<Mutex<Cloud>>>, Json(body): Json<Value>) -> Response {
    let mut cloud = cloud.lock().unwrap();
    cloud.enrolled.push(body);
    let credential = format!("credential-{}", cloud.enrolled.len());
    Json(json!({ "data": { "credential": credential } })).into_response()
}

pub(super) fn record(daemon: &Mutex<Daemon>, request: &Request) {
    let headers: serde_json::Map<String, Value> = request
        .headers()
        .iter()
        .map(|(name, value)| (name.to_string(), json!(value.to_str().unwrap_or_default())))
        .collect();
    daemon.lock().unwrap().seen.push(json!({
        "path": request.uri().path(),
        "query": request.uri().query(),
        "headers": headers,
    }));
}

async fn echo(State(daemon): State<Arc<Mutex<Daemon>>>, request: Request) -> Response {
    record(&daemon, &request);
    let mut response = Json(json!({ "ok": true })).into_response();
    let headers = response.headers_mut();
    if request.uri().path().ends_with("/output") {
        headers.insert("x-output-truncated", HeaderValue::from_static("true"));
        headers.insert(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            HeaderValue::from_static("X-Output-Truncated"),
        );
    }
    headers.insert(header::SET_COOKIE, HeaderValue::from_static("daemon=1"));
    headers.insert("x-daemon-internal", HeaderValue::from_static("1"));
    response
}

async fn size(body: Bytes) -> String {
    body.len().to_string()
}

async fn silent() {
    std::future::pending().await
}

async fn stream() -> Response {
    let every = tokio::time::interval(Duration::from_millis(20));
    let ticks = futures_util::stream::unfold((every, 0_u32), |(mut every, n)| async move {
        every.tick().await;
        let chunk = Bytes::from(format!("tick {n}\n"));
        Some((Ok::<_, std::io::Error>(chunk), (every, n + 1)))
    });
    Response::new(axum::body::Body::from_stream(ticks))
}

async fn socket_echo(State(daemon): State<Arc<Mutex<Daemon>>>, mut request: Request) -> Response {
    record(&daemon, &request);
    let upgrade = hyper::upgrade::on(&mut request);
    tokio::spawn(async move {
        let mut io = TokioIo::new(upgrade.await.unwrap());
        let mut buffer = [0_u8; 64];
        while let Ok(n) = io.read(&mut buffer).await {
            if n == 0 || io.write_all(&buffer[..n]).await.is_err() {
                return;
            }
        }
    });
    let mut response = Response::new(axum::body::Body::empty());
    *response.status_mut() = StatusCode::SWITCHING_PROTOCOLS;
    let headers = response.headers_mut();
    headers.insert(header::CONNECTION, HeaderValue::from_static("Upgrade"));
    headers.insert(header::UPGRADE, HeaderValue::from_static("websocket"));
    headers.insert(
        header::SEC_WEBSOCKET_ACCEPT,
        HeaderValue::from_static("accepted"),
    );
    response
}

pub(super) fn config(cloud: &str, daemon_socket: std::path::PathBuf) -> Config {
    Config {
        project: "project_1".into(),
        worker: "worker_1".into(),
        workspace: "workspace_1".into(),
        check_url: format!("{cloud}/v1/worker-access/check").parse().unwrap(),
        stream_url: format!("{cloud}/v1/worker-access/stream").parse().unwrap(),
        daemon_socket,
        daemon_uid: rustix::process::geteuid().as_raw(),
        gateway_port: 1,
        recheck: Duration::from_millis(100),
        enroll_url: format!("{cloud}/v1/workspace-queue/credential")
            .parse()
            .unwrap(),
        enroll_retry: Duration::from_millis(50),
        queue_credential: None,
        daemon_key: GatewayKey::parse(DAEMON_KEY).unwrap(),
    }
}

pub(super) async fn harness() -> Harness {
    harness_with(|_| {}).await
}

pub(super) async fn harness_with(change: impl FnOnce(&mut Config)) -> Harness {
    let cloud = Arc::new(Mutex::new(Cloud::default()));
    cloud.lock().unwrap().active.insert(TICKET.into());
    let cloud_address = serve(
        Router::new()
            .route("/v1/worker-access/check", post(check))
            .route("/v1/workspace-queue/credential", post(enroll))
            .with_state(cloud.clone()),
    )
    .await;
    let daemon = Arc::new(Mutex::new(Daemon::default()));
    let run = tempfile::tempdir().unwrap();
    let socket = run.path().join("daemon.sock");
    let listener = UnixListener::bind(&socket).unwrap();
    let router = Router::new()
        .route("/", any(socket_echo))
        .route("/api/chats/stream", get(stream))
        .route("/api/chats/silent", get(silent))
        .route("/api/html-preview-document/{id}", get(document::page))
        .route(MOVE_ROUTE, any(size).layer(DefaultBodyLimit::disable()))
        .fallback(echo)
        .with_state(daemon.clone());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let mut config = config(&format!("http://{cloud_address}"), socket);
    change(&mut config);
    let address = serve(app(Arc::new(Checker::new(config).unwrap()))).await;
    Harness {
        url: format!("http://{address}"),
        address,
        cloud,
        daemon,
        _run: run,
    }
}

impl Harness {
    pub(super) fn revoke(&self) {
        self.cloud.lock().unwrap().active.clear();
    }

    pub(super) fn daemon_requests(&self) -> Vec<Value> {
        self.daemon.lock().unwrap().seen.clone()
    }
}
