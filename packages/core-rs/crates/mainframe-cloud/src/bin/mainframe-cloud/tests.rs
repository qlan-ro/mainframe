mod polling;
mod sessions;

use super::*;
use axum::{Form, Json, extract::State, http::HeaderMap, routing::get};
use polling::{Observed, held};
use reqwest::{Client, RequestBuilder, Response};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{net::TcpListener, sync::Notify, task::JoinHandle};

async fn fixture(router: Router) -> (String, JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    (format!("http://{address}"), task)
}

struct Fake {
    profile: Value,
    mode: &'static str,
    device: String,
    token: String,
    polls: usize,
    issued: bool,
    reached: Arc<Notify>,
    release: Arc<Notify>,
}

type Shared = Arc<Mutex<Fake>>;

async fn device(
    State(state): State<Shared>,
    headers: HeaderMap,
    Form(params): Form<HashMap<String, String>>,
) -> Json<Value> {
    assert_eq!(headers[header::ACCEPT], "application/json");
    assert!(!headers.contains_key(header::AUTHORIZATION));
    assert_eq!(params.len(), 1);
    assert!(!params["client_id"].is_empty());
    let mut fake = state.lock().unwrap();
    fake.issued = false;
    Json(
        json!({"device_code":fake.device,"user_code":"ABCD-EFGH","verification_uri":"https://github.com/login/device","interval":1,"expires_in":60}),
    )
}

async fn token(
    State(state): State<Shared>,
    headers: HeaderMap,
    Form(params): Form<HashMap<String, String>>,
) -> Json<Value> {
    assert_eq!(headers[header::ACCEPT], "application/json");
    assert_eq!(params.len(), 3);
    assert_eq!(
        params["grant_type"],
        "urn:ietf:params:oauth:grant-type:device_code"
    );
    let (answer, hold) = {
        let mut fake = state.lock().unwrap();
        assert_eq!(params["device_code"], fake.device);
        assert!(!params["client_id"].is_empty());
        fake.polls += 1;
        let answer = match fake.mode {
            "authorization_pending" | "slow_down" | "access_denied" | "expired_token" => {
                json!({"error":fake.mode})
            }
            _ if fake.issued => json!({"error":"incorrect_device_code"}),
            _ => {
                fake.issued = true;
                json!({"access_token":fake.token,"token_type":"bearer"})
            }
        };
        (answer, fake.hold("hold_exchange"))
    };
    held(hold).await;
    Json(answer)
}

async fn profile(State(state): State<Shared>, headers: HeaderMap) -> String {
    let (mode, data, hold) = {
        let fake = state.lock().unwrap();
        assert_eq!(
            headers[header::AUTHORIZATION],
            format!("Bearer {}", fake.token)
        );
        assert!(headers.contains_key(header::USER_AGENT));
        (
            fake.mode,
            fake.profile.to_string(),
            fake.hold("hold_profile"),
        )
    };
    held(hold).await;
    if mode == "slow" {
        std::future::pending::<()>().await;
    }
    if mode == "malformed" {
        "<html>".into()
    } else {
        data
    }
}

struct Service {
    base: String,
    client: Client,
    app: Router,
    exchanged: Arc<Notify>,
    store: CloudStore,
    fake: Shared,
    github: JoinHandle<()>,
    cloud: JoinHandle<()>,
}

impl Drop for Service {
    fn drop(&mut self) {
        self.github.abort();
        self.cloud.abort();
    }
}

impl Service {
    async fn new() -> Self {
        let fake = Arc::new(Mutex::new(Fake {
            profile: json!({"id":123,"login":"first","name":null}),
            mode: "ok",
            device: nanoid::nanoid!(),
            token: nanoid::nanoid!(),
            polls: 0,
            issued: false,
            reached: Arc::default(),
            release: Arc::default(),
        }));
        let router = Router::new()
            .route("/login/device/code", post(device))
            .route("/login/oauth/access_token", post(token))
            .route("/user", get(profile))
            .with_state(fake.clone());
        let (origin, github) = fixture(router).await;
        let exchanged = Arc::new(Notify::new());
        let provider = Observed {
            github: github::Github::loopback(&origin, Duration::from_secs(1)).unwrap(),
            exchanged: exchanged.clone(),
        };
        let store = CloudStore::open(Path::new(":memory:")).unwrap();
        let desktop = HeaderValue::from_static("https://desktop.example");
        let app = app(store.clone(), provider, vec![desktop]);
        let (base, cloud) = fixture(app.clone()).await;
        Self {
            base: format!("{base}/v1"),
            client: Client::new(),
            app,
            exchanged,
            store,
            fake,
            github,
            cloud,
        }
    }

    fn post(&self, path: &str) -> RequestBuilder {
        self.client.post(format!("{}{path}", self.base))
    }

    async fn start(&self) -> Value {
        let c = data(self.post("/auth/device")).await;
        assert_eq!(c["userCode"], "ABCD-EFGH");
        assert_ne!(c["deviceCode"], self.fake.lock().unwrap().device);
        c["deviceCode"].clone()
    }

    fn poll(&self, code: &Value) -> RequestBuilder {
        self.post("/auth/token").json(&json!({"deviceCode":code}))
    }

    async fn login(&self) -> Value {
        let code = self.start().await;
        wait_interval().await;
        let grant = data(self.poll(&code)).await;
        assert_eq!(grant["expiresIn"], 900);
        assert_eq!(grant["refreshExpiresIn"], 90 * 86400);
        assert!(!grant.to_string().contains(&self.fake.lock().unwrap().token));
        grant
    }

    fn me(&self, grant: &Value) -> RequestBuilder {
        self.client
            .get(format!("{}/me", self.base))
            .bearer_auth(access(grant))
    }

    fn refresh(&self, grant: &Value) -> RequestBuilder {
        self.post("/auth/refresh")
            .json(&json!({"refreshToken":grant["refreshToken"]}))
    }
}

fn access(grant: &Value) -> &str {
    grant["accessToken"].as_str().unwrap()
}

async fn wait_interval() {
    advance(1).await;
}

async fn advance(seconds: u64) {
    tokio::time::pause();
    tokio::time::advance(Duration::from_secs(seconds)).await;
    tokio::time::resume();
}

async fn send(request: RequestBuilder) -> Response {
    let response = request.send().await.unwrap();
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    response
}

async fn data(request: RequestBuilder) -> Value {
    let response = send(request).await;
    assert_eq!(response.status(), 200);
    response.json::<Value>().await.unwrap()["data"].clone()
}

async fn error(request: RequestBuilder, status: u16, code: &str) {
    let response = send(request).await;
    assert_eq!(response.status(), status);
    assert_eq!(response.json::<Value>().await.unwrap()["code"], code);
}

#[tokio::test]
async fn polls_respect_pending_and_longer_intervals() {
    let s = Service::new().await;
    let code = s.start().await;
    error(s.poll(&code), 400, "authorization_pending").await;
    for mode in ["authorization_pending", "slow_down"] {
        s.fake.lock().unwrap().mode = mode;
        wait_interval().await;
        error(s.poll(&code), 400, mode).await;
    }
    wait_interval().await;
    error(s.poll(&code), 400, "authorization_pending").await;
    assert_eq!(s.fake.lock().unwrap().polls, 2);
}

#[tokio::test]
async fn terminal_answers_end_the_challenge() {
    let s = Service::new().await;
    for mode in ["access_denied", "expired_token"] {
        s.fake.lock().unwrap().mode = mode;
        let code = s.start().await;
        wait_interval().await;
        error(s.poll(&code), 400, mode).await;
        error(s.poll(&code), 400, "expired_token").await;
    }
}

#[tokio::test]
async fn a_rename_preserves_membership_and_a_recycled_login_cannot_inherit_it() {
    let s = Service::new().await;
    let first = s.login().await;
    let me = data(s.me(&first)).await;
    assert_eq!(me["name"], "first");
    data(
        s.post("/projects")
            .bearer_auth(access(&first))
            .json(&json!({"id":"p","name":"Work"})),
    )
    .await;
    s.fake.lock().unwrap().profile = json!({"id":123,"login":"renamed","name":"New name"});
    let renamed = s.login().await;
    let updated = data(s.me(&renamed)).await;
    assert_eq!(updated["id"], me["id"]);
    assert_eq!(updated["name"], "New name");
    s.fake.lock().unwrap().profile = json!({"id":456,"login":"first"});
    let other = s.login().await;
    assert_ne!(data(s.me(&other)).await["id"], me["id"]);
    let projects = |grant: &Value| {
        s.client
            .get(format!("{}/projects", s.base))
            .bearer_auth(access(grant))
    };
    assert_eq!(data(projects(&renamed)).await[0]["id"], "p");
    assert_eq!(data(projects(&other)).await, json!([]));
}
