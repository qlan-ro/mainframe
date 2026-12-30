//! The Computer Use routes over real HTTP on loopback, where any process of
//! this login, an agent's shell included, may call them.

use std::sync::Arc;
use std::time::Duration;

use mainframe_computer::fake::{AcceptAnyPeer, FakeHelper};
use mainframe_computer::protocol::{AppTarget, FromHelper, ToHelper};
use mainframe_computer::{
    AppRequest, ComputerConfig, ComputerError, ComputerUse, Provider, Timing,
};
use mainframe_types::computer::{ComputerMode, ComputerPermission, ComputerState, ComputerUpdate};
use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};
use tokio::sync::broadcast;
use tokio_util::sync::CancellationToken;

use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, create_chat, create_project, new_chat};

pub(in crate::routes) struct Daemon {
    pub client: RouteClient,
    pub chat: String,
    pub project: String,
    pub helper: FakeHelper,
    pub computer: Arc<ComputerUse>,
    pub events: broadcast::Receiver<DaemonEvent>,
    _dir: tempfile::TempDir,
}

impl Daemon {
    /// Computer Use is switched on and the helper connected.
    pub(in crate::routes) async fn start(ctx: Arc<AppCtx>) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("computer/helper.sock");
        let helper = FakeHelper::start(&socket).unwrap();
        let computer = ComputerUse::new(ComputerConfig {
            socket,
            daemon_version: "test".into(),
            supported: true,
            settings: Arc::new(ctx.core.db.clone()),
            peer: Arc::new(AcceptAnyPeer),
            timing: Timing::default(),
            on_change: crate::wiring::computer::announce(
                ctx.core.broadcast.clone(),
                &ctx.chat.chat_manager,
            ),
        });
        computer.start().unwrap();
        ctx.chat.orchestration.attach_computer(computer.clone());
        let events = ctx.core.broadcast.subscribe();
        let client = RouteClient::start(ctx).await;
        let project = create_project(&client.ctx, "computer");
        let project = project.await.id;
        let chat = create_chat(&client.ctx, new_chat(&project)).await.id;
        let mut daemon = Self {
            client,
            chat,
            project,
            helper,
            computer,
            events,
            _dir: dir,
        };
        daemon.switch(true).await;
        daemon.until(None, "ready").await;
        daemon
    }

    pub(in crate::routes) async fn switch(&self, enabled: bool) {
        let body = json!({ "computerUse": { "enabled": enabled } });
        let route = "PUT /api/settings/general";
        self.client.data(route, body).await;
    }

    pub(in crate::routes) async fn state(&self) -> Value {
        let route = format!("GET /api/chats/{}/computer", self.chat);
        self.client.data(&route, "").await
    }

    /// Reads the state again whenever the WebSocket event says to.
    pub(in crate::routes) async fn until(&mut self, chat_id: Option<String>, wanted: &str) {
        let update = DaemonEvent::ComputerUpdated(ComputerUpdate { chat_id });
        let wait = async {
            loop {
                while self.events.recv().await.unwrap() != update {}
                if self.state().await["state"] == wanted {
                    return;
                }
            }
        };
        let wait = tokio::time::timeout(Duration::from_secs(10), wait).await;
        wait.unwrap_or_else(|_| panic!("never {wanted}"));
    }

    async fn approve_looking(&self) {
        let process = CancellationToken::new();
        let state = self.ask(&self.chat, process).await;
        assert!(matches!(state, Ok(ComputerState::Active { .. })));
    }

    pub(in crate::routes) async fn ask(
        &self,
        chat: &str,
        process: CancellationToken,
    ) -> Result<ComputerState, ComputerError> {
        let request = AppRequest {
            chat_id: chat.into(),
            chat_title: "Test the app".into(),
            provider: Provider::new("claude", "Claude Code"),
            reports_to: None,
            app: AppTarget::BundleId("com.apple.Notes".into()),
            mode: ComputerMode::SeeOnly,
            process,
        };
        let never = CancellationToken::new();
        let wait = Duration::from_secs(5);
        self.computer.request_app(request, wait, &never).await
    }

    /// An approval bound to the credential of the process `session`, as the
    /// tool binds it.
    pub(in crate::routes) async fn approve_for(&self, chat: &str, session: &str) {
        let service = &self.client.ctx.chat.orchestration;
        let token = service.issue_launch(chat, session).await.token;
        let caller = service.credentials().resolve(token.expose()).unwrap();
        let state = self.ask(chat, caller.cancel).await;
        assert!(matches!(state, Ok(ComputerState::Active { .. })));
    }

    /// The helper heard that the newest grant is over, and nobody holds one.
    pub(in crate::routes) async fn assert_released(&self, chat: &str) {
        let newest = self
            .helper
            .received()
            .into_iter()
            .rev()
            .find_map(|m| match m {
                ToHelper::RequestApp { id, .. } => Some(format!("g{id}")),
                _ => None,
            });
        let released = |m: &ToHelper| matches!(m, ToHelper::Release { grant_id, .. } if Some(grant_id) == newest.as_ref());
        let told = self.helper.wait_for(released);
        tokio::time::timeout(Duration::from_secs(5), told)
            .await
            .unwrap();
        let state = self.computer.state_of(chat).await;
        assert!(!matches!(state, ComputerState::Active { .. }), "{state:?}");
    }

    /// Calls a Mainframe tool with `chat`'s own credential.
    pub(in crate::routes) async fn tool(&self, token: &str, name: &str, args: Value) -> Value {
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": { "name": name, "arguments": args } });
        let request = self.client.request("POST /mcp").bearer_auth(token);
        let reply = request.json(&body).send().await.unwrap();
        let mut reply: Value = reply.json().await.unwrap();
        reply["result"].take()
    }
}

#[tokio::test]
async fn no_route_gives_or_widens_an_approval() {
    let mut daemon = Daemon::start(AppCtx::test_ctx()).await;
    let base = format!("/api/chats/{}/computer", daemon.chat);
    let wish = json!({
        "state": "active", "mode": "seeAndControl", "grantId": "g1", "answer": "granted",
        "app": { "name": "Notes", "bundleId": "com.apple.Notes" }
    });
    let attack = async |daemon: &Daemon| {
        for method in ["GET", "POST", "PUT", "PATCH", "DELETE"] {
            for path in ["", "/request", "/grant", "/approve", "/act", "/observe"] {
                daemon
                    .client
                    .send(&format!("{method} {base}{path}"), &wish)
                    .await;
            }
            for path in ["", "/a_1", "/a_2"] {
                let route = format!("{method} /api/computer/always-allowed{path}");
                daemon.client.send(&route, &wish).await;
            }
        }
        daemon.switch(true).await;
    };

    attack(&daemon).await;
    assert_eq!(daemon.state().await, json!({ "state": "ready" }));
    let asked = |m: &ToHelper| matches!(m, ToHelper::RequestApp { .. });
    assert!(!daemon.helper.received().iter().any(asked));

    daemon.approve_looking().await;
    let approved = daemon.state().await;
    assert_eq!(approved["mode"], "seeOnly");
    attack(&daemon).await;
    assert_eq!(daemon.state().await, approved);

    // The one thing an agent can do is take it away.
    let stop = format!("POST {base}/stop");
    daemon.client.data(&stop, &wish).await;
    let chat = daemon.chat.clone();
    daemon.until(Some(chat), "stopped").await;
    attack(&daemon).await;
    daemon.client.data(&stop, &wish).await;
    let stopped = json!({ "state": "stopped", "reason": "person", "app": "Notes" });
    assert_eq!(daemon.state().await, stopped);
    let received = daemon.helper.received();
    assert_eq!(received.iter().filter(|m| asked(m)).count(), 1);
}

#[tokio::test]
async fn the_always_allowed_apps_are_listed_and_taken_back() {
    let mut daemon = Daemon::start(AppCtx::test_ctx()).await;
    let list = "GET /api/computer/always-allowed";
    let entry = json!({ "entryId": "a_1", "name": "Notes", "bundleId": "com.apple.Notes",
        "signer": "Apple", "mode": "seeAndControl", "allowedAt": 1_766_448_000_000_i64 });
    assert_eq!(daemon.client.data(list, "").await, json!([entry]));
    let revoke = "DELETE /api/computer/always-allowed/a_1";
    assert_eq!(daemon.client.data(revoke, "").await, json!([]));
    daemon.until(None, "ready").await;

    daemon.switch(false).await;
    let off = "GET /api/computer/always-allowed | | Computer Use is switched off in Mainframe's settings.
        DELETE /api/computer/always-allowed/a_1 | | Computer Use is switched off in Mainframe's settings.";
    daemon.client.assert_refused(503, off).await;
}

#[tokio::test]
async fn the_setting_is_off_by_default_and_switching_it_off_ends_everything() {
    let daemon = Daemon::start(AppCtx::test_ctx()).await;
    daemon.approve_looking().await;
    daemon.switch(false).await;
    assert_eq!(daemon.state().await, json!({ "state": "off" }));
    let general = "GET /api/settings/general";
    let off = json!({ "enabled": false });
    assert_eq!(daemon.client.data(general, "").await["computerUse"], off);

    let fresh = RouteClient::start(AppCtx::test_ctx()).await;
    assert_eq!(fresh.data(general, "").await["computerUse"], off);
    let missing = "GET /api/chats/nope/computer | | Session not found
        POST /api/chats/nope/computer/stop | | Session not found";
    fresh.assert_refused(404, missing).await;
}

#[tokio::test]
async fn the_host_route_tells_the_helper_and_no_chats_app() {
    let mut daemon = Daemon::start(AppCtx::test_ctx()).await;
    let route = "GET /api/computer";
    let ready = json!({ "supported": true, "state": { "state": "ready" } });
    daemon.approve_looking().await;
    assert_eq!(daemon.client.data(route, "").await, ready);

    daemon.computer.release(&daemon.chat);
    daemon.helper.event(FromHelper::PermissionsChanged {
        missing_permissions: vec![ComputerPermission::Accessibility],
    });
    daemon.until(None, "permissionMissing").await;
    let state = json!({ "state": "permissionMissing", "missing": ["accessibility"] });
    assert_eq!(daemon.client.data(route, "").await["state"], state);

    daemon.switch(false).await;
    let off = json!({ "supported": true, "state": { "state": "off" } });
    assert_eq!(daemon.client.data(route, "").await, off);
    let fresh = RouteClient::start(AppCtx::test_ctx()).await;
    let elsewhere = json!({ "supported": false, "state": { "state": "off" } });
    assert_eq!(fresh.data(route, "").await, elsewhere);
}
