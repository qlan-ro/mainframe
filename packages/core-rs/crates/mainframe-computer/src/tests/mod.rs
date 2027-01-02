//! [`ComputerUse`] against [`FakeHelper`] over a real socket.

use std::future::Future;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use mainframe_types::computer::{ComputerMode, ComputerState, StopReason};
use mainframe_types::settings_kv::{MemorySettings, SettingsKv as _};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

use crate::fake::{AcceptAnyPeer, FakeHelper};
use crate::peer::PeerCheck;
use crate::protocol::{Action, AppTarget, FromHelper, Target, ToHelper};
use crate::{AppRequest, Change, ComputerConfig, ComputerError, ComputerUse, Provider, Timing};

mod actions;
mod always;
mod faults;
mod goals;
mod grants;
mod questions;
mod switch;
mod views;
mod wire;

pub(super) const FAST: Timing = Timing {
    heartbeat: Duration::from_millis(50),
    silence: Duration::from_millis(500),
    retry: Duration::from_millis(20),
    handshake: Duration::from_millis(500),
    status: Duration::from_millis(500),
    observe: Duration::from_millis(500),
    approval: Duration::from_secs(5),
    action: Duration::from_millis(100),
    batch: Duration::from_secs(1),
    view: Duration::from_millis(100),
    grace: Duration::from_millis(200),
};

pub(super) struct Rig {
    pub computer: Arc<ComputerUse>,
    pub helper: FakeHelper,
    pub settings: Arc<MemorySettings>,
    /// The process of every chat in the test, until it is stopped.
    pub process: CancellationToken,
    changes: watch::Receiver<Vec<Change>>,
    socket: PathBuf,
    _dir: tempfile::TempDir,
}

pub(super) async fn soon<T>(what: impl Future<Output = T>) -> T {
    tokio::time::timeout(Duration::from_secs(5), what)
        .await
        .expect("took too long")
}

impl Rig {
    pub(super) async fn start() -> Self {
        let rig = Self::with(Arc::new(AcceptAnyPeer), "true", FAST);
        rig.until("chat", |state| *state == ComputerState::Ready)
            .await;
        rig
    }

    pub(super) fn with(peer: Arc<dyn PeerCheck>, enabled: &str, timing: Timing) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("computer/helper.sock");
        let helper = FakeHelper::start(&socket).unwrap();
        let kv = MemorySettings::default().with("general", "computerUse.enabled", enabled);
        let settings = Arc::new(kv);
        let (sender, changes) = watch::channel(Vec::new());
        let computer = ComputerUse::new(ComputerConfig {
            socket: socket.clone(),
            daemon_version: "test".into(),
            supported: true,
            settings: settings.clone(),
            peer,
            timing,
            on_change: Box::new(move |change| sender.send_modify(|all| all.push(change))),
        });
        computer.start().unwrap();
        Self {
            computer,
            helper,
            settings,
            process: CancellationToken::new(),
            changes,
            socket,
            _dir: dir,
        }
    }

    /// Waits for a state, woken only by the changes the daemon announces.
    pub(super) async fn until(&self, chat: &str, wanted: impl Fn(&ComputerState) -> bool) {
        let mut changes = self.changes.clone();
        soon(async {
            while !wanted(&self.computer.state_of(chat).await) {
                changes.changed().await.unwrap();
            }
        })
        .await;
    }

    pub(super) async fn switch(&self, enabled: &str) {
        let kv = &self.settings;
        kv.set("general", "computerUse.enabled", enabled)
            .await
            .unwrap();
        self.computer.refresh().await;
    }

    pub(super) fn restart_helper(&mut self) {
        self.helper.kill();
        self.helper = FakeHelper::start(&self.socket).unwrap();
    }

    pub(super) async fn ask(
        &self,
        chat: &str,
        mode: ComputerMode,
        wait: Duration,
    ) -> Result<ComputerState, ComputerError> {
        self.ask_for("com.apple.Notes", chat, mode, wait).await
    }

    pub(super) async fn ask_for(
        &self,
        app: &str,
        chat: &str,
        mode: ComputerMode,
        wait: Duration,
    ) -> Result<ComputerState, ComputerError> {
        let request = self.request(app, chat, mode);
        let never = CancellationToken::new();
        soon(self.computer.request_app(request, wait, &never)).await
    }

    pub(super) fn request(&self, app: &str, chat: &str, mode: ComputerMode) -> AppRequest {
        AppRequest {
            chat_id: chat.into(),
            chat_title: "Test the app".into(),
            provider: Provider::new("claude", "Claude Code"),
            reports_to: None,
            app: AppTarget::BundleId(app.into()),
            mode,
            process: self.process.clone(),
        }
    }

    pub(super) async fn grant(&self, chat: &str, mode: ComputerMode) {
        let state = self.ask(chat, mode, Duration::from_secs(5)).await.unwrap();
        assert!(matches!(state, ComputerState::Active { mode: m, .. } if m == mode));
    }

    /// Looks, and returns the observation's id.
    pub(super) async fn look(&self, chat: &str) -> Result<String, ComputerError> {
        let never = CancellationToken::new();
        let seen = soon(self.computer.observe(chat, false, 0, &never)).await?;
        Ok(seen.observation.observation_id)
    }

    pub(super) fn grant_id(&self, chat: &str) -> String {
        let session = self.computer.session_of(chat).unwrap();
        session.grant().unwrap().grant_id
    }

    pub(super) async fn until_stopped(&self, chat: &str, reason: StopReason) {
        self.until(
            chat,
            |s| matches!(s, ComputerState::Stopped { reason: r, .. } if *r == reason),
        )
        .await;
    }

    pub(super) fn questions_received(&self) -> Vec<u64> {
        let received = self.helper.received();
        let ids = received.iter().filter_map(|message| match message {
            ToHelper::RequestApp { id, .. } => Some(*id),
            _ => None,
        });
        ids.collect()
    }

    /// Puts any JSON on the wire as one frame.
    pub(super) fn send(&self, message: &serde_json::Value) {
        let body = message.to_string();
        let length = u32::try_from(body.len()).unwrap();
        self.helper
            .raw([&length.to_be_bytes(), body.as_bytes()].concat());
    }

    pub(super) fn person_takes_over(&self, chat: &str) {
        self.helper.event(FromHelper::PersonTookOver {
            chat_id: chat.into(),
            grant_id: self.grant_id(chat),
        });
    }

    pub(super) fn acts_received(&self) -> usize {
        acts(&self.helper.received())
    }

    pub(super) async fn until_acts(&self, count: usize) {
        soon(self.helper.wait_until(|all| acts(all) == count)).await;
    }
}

pub(super) fn press(element: &str) -> Action {
    Action::Press {
        target: Target::Element(element.into()),
    }
}

fn acts(received: &[ToHelper]) -> usize {
    let acts = received.iter();
    acts.filter(|m| matches!(m, ToHelper::Act { .. })).count()
}
