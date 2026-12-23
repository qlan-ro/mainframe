//! A chat that moves to another adapter leaves every connection of its old
//! profile: requests for it there get `-32002`, its frames stop, and the new
//! profile's connections take it over. The old sockets keep their other
//! sessions, and a refused switch moves nothing.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;
use std::time::Duration;

use mainframe_adapter_api::resolve_executable::{ResolvedExecutable, not_on_path};
use mainframe_adapter_api::{BoxFuture, RefreshDeps, RunResult, Runner};
use mainframe_adapter_mock::MockCliAdapter;
use mainframe_chat::chat_surface::ChatSurface;
use mainframe_runtime::test_support::poll_until;
use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};
use support::WsClient;
use support::facade::{FacadeServer, activate, request, revision_event, spawn_facade_server};
use support::tool_timing_adapter::ToolTimingAdapter;

const OLD: &str = "mock-cli";
const NEW: &str = "tool-timing-cli";

/// Runs no `--version` probe, so each test adapter's own answer marks it installed.
struct NoProbe;

impl Runner for NoProbe {
    fn run(
        &self,
        _cmd: String,
        _args: Vec<String>,
        _timeout: Duration,
    ) -> BoxFuture<'_, RunResult> {
        Box::pin(async {
            RunResult {
                ok: false,
                stdout: String::new(),
            }
        })
    }
}

impl RefreshDeps for NoProbe {
    fn resolve_executable(&self, adapter_id: String) -> BoxFuture<'_, ResolvedExecutable> {
        Box::pin(async move { not_on_path(&adapter_id) })
    }

    fn emit_event(&self, _event: DaemonEvent) {}
}

/// A server whose chat runs on `OLD`, with an installed `NEW` to move it to.
async fn switchable() -> FacadeServer {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let registry = &facade.server.ctx.core.adapter_registry;
    registry.register(Arc::new(ToolTimingAdapter::default()));
    registry.configure_refresh(Arc::new(NoProbe));
    registry.seed_static_snapshots();
    registry.allow_refresh();
    registry.refresh_all().await;
    facade
}

/// A plain client of `profile`'s route, initialized.
async fn connect_to(facade: &FacadeServer, profile: &str) -> WsClient {
    let path = format!("/acp/{profile}");
    let mut ws = WsClient::connect(facade.server.addr, &path, None)
        .await
        .unwrap();
    let init = json!({ "protocolVersion": 2, "info": { "name": "plain", "version": "1" },
        "capabilities": {} });
    request(&mut ws, 0, "initialize", init).await;
    ws
}

/// How the chat leaves `OLD`.
#[derive(Clone, Copy, Debug)]
enum Move {
    /// `PATCH /config`, which only a chat that never ran allows.
    Config,
    /// `switch-provider` before the chat's first message.
    FirstSwitch,
    /// `switch-provider` once the chat's native session exists.
    NativeSwitch,
}

/// The daemon's answer, once the history load each peer's resume started
/// behind its reply no longer holds the chat (`409` until then).
async fn move_chat(facade: &FacadeServer, chat: &str, how: Move) -> (reqwest::StatusCode, String) {
    if let Move::NativeSwitch = how {
        let id = chat.to_string();
        let db = &facade.server.ctx.core.db;
        db.call(move |db| db.segments.record_native_id(&id, "native-1", None))
            .await
            .unwrap();
    }
    let http = reqwest::Client::new();
    let url = |path: &str| facade.server.http_url(&format!("/api/chats/{chat}/{path}"));
    let body = json!({ "adapterId": NEW });
    let mut answer = None;
    poll_until(
        Duration::from_secs(2),
        Duration::from_millis(20),
        async || {
            let sent = match how {
                Move::Config => http.patch(url("config")).json(&body).send().await,
                _ => http.post(url("switch-provider")).json(&body).send().await,
            };
            let response = sent.unwrap();
            if response.status() == reqwest::StatusCode::CONFLICT {
                return false;
            }
            answer = Some((response.status(), response.text().await.unwrap()));
            true
        },
    )
    .await
    .unwrap_or_else(|_| panic!("{how:?}: the chat stayed busy"));
    answer.unwrap()
}

fn prompt(chat: &str) -> Value {
    json!({ "sessionId": chat, "prompt": [{ "type": "text", "text": "hi" }] })
}

/// No frame for `chat` reaches `ws` within a quiet window.
async fn assert_nothing_for(ws: &mut WsClient, chat: &str) {
    let quiet = tokio::time::timeout(Duration::from_millis(300), async {
        loop {
            let frame = ws.read_event().await;
            assert_ne!(frame["params"]["sessionId"], json!(chat), "{frame}");
        }
    });
    let _: Result<(), _> = quiet.await;
}

/// Frames for the chat stop while `a`'s other session still streams, and a
/// prompt or a fresh resume for the chat gets `-32002`.
async fn old_peers_lost_it(
    facade: &FacadeServer,
    peers: [&mut WsClient; 2],
    chat: &str,
    other: &str,
) {
    let hub = &facade.server.ctx.chat.facade_hub;
    hub.on_chat_surface_event(revision_event(chat, "after the move"));
    hub.on_chat_surface_event(revision_event(other, "still here"));
    let [a, b] = peers;
    let next = a.read_event().await;
    assert_eq!(next["params"]["sessionId"], json!(other), "{next}");
    for ws in [a, b] {
        assert_nothing_for(ws, chat).await;
        let refused = request(ws, 10, "session/prompt", prompt(chat)).await;
        assert_eq!(refused["error"]["code"], json!(-32002), "{refused}");
        let resume = json!({ "sessionId": chat, "cwd": facade.cwd() });
        let refused = request(ws, 11, "session/resume", resume).await;
        assert_eq!(refused["error"]["code"], json!(-32002), "{refused}");
    }
}

/// A client of `NEW` resumes the chat and runs a turn on it; none of that
/// turn reaches the old peers.
async fn new_profile_runs_it(facade: &FacadeServer, peers: [&mut WsClient; 2], chat: &str) {
    let mut fresh = connect_to(facade, NEW).await;
    activate(&mut fresh, facade, chat, 1).await;
    let reply = request(&mut fresh, 2, "session/prompt", prompt(chat)).await;
    assert!(reply.get("result").is_some(), "{reply}");
    for ws in peers {
        assert_nothing_for(ws, chat).await;
    }
}

/// Two plain peers held the chat on `OLD`, and one of them another chat too.
#[tokio::test]
async fn a_moved_chat_leaves_its_old_profile_and_runs_on_the_new_one() {
    for how in [Move::Config, Move::FirstSwitch, Move::NativeSwitch] {
        let facade = switchable().await;
        let (chat, other) = (facade.chat_id.clone(), facade.create_chat().await);
        let mut a = connect_to(&facade, OLD).await;
        activate(&mut a, &facade, &chat, 1).await;
        activate(&mut a, &facade, &other, 2).await;
        let mut b = connect_to(&facade, OLD).await;
        activate(&mut b, &facade, &chat, 1).await;

        let (status, body) = move_chat(&facade, &chat, how).await;
        assert!(status.is_success(), "{how:?}: {status} {body}");

        old_peers_lost_it(&facade, [&mut a, &mut b], &chat, &other).await;
        new_profile_runs_it(&facade, [&mut a, &mut b], &chat).await;
    }
}

/// A switch the daemon refuses moves nothing: the chat stays with its peers.
#[tokio::test]
async fn a_refused_switch_leaves_the_chat_with_its_profile() {
    let facade = switchable().await;
    let chat = facade.chat_id.clone();
    let mut peer = connect_to(&facade, OLD).await;
    activate(&mut peer, &facade, &chat, 1).await;

    let url = facade
        .server
        .http_url(&format!("/api/chats/{chat}/switch-provider"));
    let body = json!({ "adapterId": "absent" });
    let refused = reqwest::Client::new().post(url).json(&body).send().await;
    assert_eq!(refused.unwrap().status(), 422);

    let hub = &facade.server.ctx.chat.facade_hub;
    hub.on_chat_surface_event(revision_event(&chat, "still here"));
    let frame = peer.read_event().await;
    assert_eq!(frame["params"]["sessionId"], json!(chat), "{frame}");
    let mut other = connect_to(&facade, NEW).await;
    let resume = json!({ "sessionId": chat, "cwd": facade.cwd() });
    let refused = request(&mut other, 1, "session/resume", resume).await;
    assert_eq!(refused["error"]["code"], json!(-32002), "{refused}");
}
