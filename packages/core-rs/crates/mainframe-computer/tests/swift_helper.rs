//! The real client against the real helper's server and session, with a fake
//! engine behind them. Run by `packages/computer-use-helper/scripts/test-with-daemon.sh`,
//! which builds that server and names it in `FAKE_HELPER_SERVER`.
#![cfg(target_os = "macos")]
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::future::Future;
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use mainframe_computer::peer::{PeerCheck, PeerError};
use mainframe_computer::protocol::{Action, AppTarget, Outcome, OutcomeStatus, Reason, Target};
use mainframe_computer::{AppRequest, ComputerConfig, ComputerError, ComputerUse, Timing};
use mainframe_runtime::test_support::poll_until;
use mainframe_types::computer::{
    ComputerMode, ComputerPermission, ComputerQuestion, ComputerState, StopReason,
};
use mainframe_types::settings_kv::MemorySettings;
use tokio::io::{AsyncBufReadExt as _, AsyncWriteExt as _, BufReader, Lines};
use tokio::net::UnixStream;
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio_util::sync::CancellationToken;

const CHAT: &str = "chat";

struct AcceptAny;

impl PeerCheck for AcceptAny {
    fn check(&self, _: &UnixStream) -> Result<(), PeerError> {
        Ok(())
    }
}

struct Rig {
    computer: Arc<ComputerUse>,
    process: CancellationToken,
    commands: ChildStdin,
    reports: Lines<BufReader<ChildStdout>>,
    _helper: Child,
    _data: tempfile::TempDir,
}

async fn soon<T>(what: impl Future<Output = T>) -> T {
    tokio::time::timeout(Duration::from_secs(20), what)
        .await
        .expect("took too long")
}

async fn poll(condition: impl AsyncFnMut() -> bool) {
    let (limit, pause) = (Duration::from_secs(10), Duration::from_millis(20));
    poll_until(limit, pause, condition).await.unwrap();
}

impl Rig {
    async fn start() -> Self {
        // Short, because macOS limits a socket's path to 103 bytes.
        let data = tempfile::tempdir_in("/tmp").unwrap();
        let mut helper = Command::new(std::env::var("FAKE_HELPER_SERVER").unwrap())
            .arg(data.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let mut reports = BufReader::new(helper.stdout.take().unwrap()).lines();
        let listening = soon(reports.next_line()).await.unwrap();
        assert_eq!(listening.as_deref(), Some("listening"));
        let settings = MemorySettings::default().with("general", "computerUse.enabled", "true");
        let computer = ComputerUse::new(ComputerConfig {
            socket: data.path().join("computer/helper.sock"),
            daemon_version: "test".into(),
            supported: true,
            settings: Arc::new(settings),
            peer: Arc::new(AcceptAny),
            timing: Timing::default(),
            on_change: Box::new(|_| {}),
        });
        computer.start().unwrap();
        let rig = Self {
            computer,
            process: CancellationToken::new(),
            commands: helper.stdin.take().unwrap(),
            reports,
            _helper: helper,
            _data: data,
        };
        rig.until(ComputerState::Ready).await;
        rig
    }

    async fn until(&self, wanted: ComputerState) {
        poll(async || self.computer.state_of(CHAT).await == wanted).await;
    }

    async fn until_lost(&self, reason: StopReason) {
        let app = Some("Shop".to_owned());
        self.until(ComputerState::Stopped { reason, app }).await;
    }

    /// Gives the helper a command and returns its report.
    async fn tell(&mut self, command: &str) -> String {
        let line = format!("{command}\n");
        self.commands.write_all(line.as_bytes()).await.unwrap();
        soon(self.reports.next_line()).await.unwrap().unwrap()
    }

    async fn until_report(&mut self, part: &str) {
        poll(async || self.tell("report").await.contains(part)).await;
    }

    async fn ask(&self, chat: &str) -> Result<ComputerState, ComputerError> {
        let request = AppRequest {
            chat_id: chat.into(),
            chat_title: "Test the app".into(),
            provider: mainframe_computer::Provider::new("claude", "Claude Code"),
            reports_to: None,
            app: AppTarget::BundleId("com.example.Shop".into()),
            mode: ComputerMode::SeeAndControl,
            process: self.process.clone(),
        };
        let (wait, never) = (Duration::from_secs(10), CancellationToken::new());
        soon(self.computer.request_app(request, wait, &never)).await
    }

    async fn grant(&self) {
        let state = self.ask(CHAT).await.unwrap();
        assert!(matches!(state, ComputerState::Active { app, .. } if app.name == "Shop"));
    }

    async fn look(&self) -> Result<String, ComputerError> {
        let never = CancellationToken::new();
        let seen = soon(self.computer.observe(CHAT, false, 0, &never)).await?;
        Ok(seen.observation.observation_id)
    }

    /// Looks, and then presses `elements`.
    async fn press(&self, elements: &[&str]) -> Vec<Outcome> {
        let look = self.look().await.unwrap();
        let never = CancellationToken::new();
        let (computer, elements) = (&self.computer, press(elements));
        let act = soon(computer.act(CHAT, &look, elements, false, &never));
        act.await.unwrap().outcomes
    }
}

fn press(elements: &[&str]) -> Vec<Action> {
    let press = |element: &&str| Action::Press {
        target: Target::Element((*element).into()),
    };
    elements.iter().map(press).collect()
}

const DONE: Outcome = Outcome {
    status: OutcomeStatus::Done,
    reason: None,
};
const ASKED: Outcome = Outcome {
    status: OutcomeStatus::Refused,
    reason: Some(Reason::NeedsApproval),
};

#[tokio::test]
#[ignore = "needs the Swift helper: scripts/test-with-daemon.sh"]
async fn a_chat_is_approved_acts_and_gives_the_app_back() {
    let mut rig = Rig::start().await;
    rig.grant().await;
    assert_eq!(rig.press(&["e1", "e1"]).await, [DONE, DONE]);
    assert_eq!(rig.ask("other").await, Err(ComputerError::OtherChat));

    // The person's yes to one risky action lets it through once.
    assert_eq!(rig.press(&["e4"]).await, [ASKED]);
    rig.until_report("panel=false").await;
    assert_eq!(rig.press(&["e4"]).await, [DONE]);

    rig.tell("silent").await;
    assert_eq!(rig.press(&["e4"]).await, [ASKED]);
    rig.until_report("panel=true posted=3").await;
    poll(async || rig.computer.question(CHAT) == Some(ComputerQuestion::Press)).await;
    rig.computer.release(CHAT);
    rig.until_report("sign=false panel=false posted=3").await;
}

#[tokio::test]
#[ignore = "needs the Swift helper: scripts/test-with-daemon.sh"]
async fn an_act_shows_what_it_changed_and_the_next_one_builds_on_it() {
    let rig = Rig::start().await;
    rig.grant().await;
    let look = rig.look().await.unwrap();
    let never = CancellationToken::new();
    let first = rig.computer.act(CHAT, &look, press(&["e1"]), false, &never);
    let view = soon(first).await.unwrap().view.unwrap();
    assert_eq!(view.since, Some(look));
    assert!(view.image.is_none());
    assert_eq!(view.elements.len(), 1);
    let new = &view.elements[0];
    assert_eq!((&*new.id, new.after.as_deref()), ("e5", Some("e4")));

    let look = &view.observation_id;
    let second = rig.computer.act(CHAT, look, press(&["e1"]), true, &never);
    let view = soon(second).await.unwrap().view.unwrap();
    // Frames mean something only now, so all of them come.
    assert_eq!((view.since, view.elements.len()), (None, 6));
    assert!(view.image.is_some());
}

#[tokio::test]
#[ignore = "needs the Swift helper: scripts/test-with-daemon.sh"]
async fn an_app_allowed_for_good_needs_no_panel_until_it_is_taken_back() {
    let mut rig = Rig::start().await;
    assert_eq!(rig.computer.always_allowed().await, Ok(vec![]));
    rig.tell("always").await;
    rig.grant().await;
    rig.computer.release(CHAT);
    rig.tell("silent").await;
    rig.grant().await;
    let listed = rig.computer.always_allowed().await.unwrap();
    assert_eq!(listed[0].bundle_id, "com.example.Shop");
    let entry = &listed[0].entry_id;
    let left = rig.computer.revoke_always_allowed(entry).await;
    assert_eq!(left, Ok(vec![]));
    rig.until_lost(StopReason::Person).await;
    rig.until_report("sign=false panel=false").await;
}

#[tokio::test]
#[ignore = "needs the Swift helper: scripts/test-with-daemon.sh"]
async fn a_no_is_told_and_nobody_is_asked_again_at_once() {
    let mut rig = Rig::start().await;
    rig.tell("no").await;
    assert_eq!(rig.ask(CHAT).await, Err(ComputerError::Denied));
    assert_eq!(rig.ask("other").await, Err(ComputerError::CoolingDown));
}

#[tokio::test]
#[ignore = "needs the Swift helper: scripts/test-with-daemon.sh"]
async fn a_cancelled_act_stops_the_engine_within_a_quarter_second() {
    let mut rig = Rig::start().await;
    rig.grant().await;
    let look = rig.look().await.unwrap();
    rig.tell("hang").await;
    let cancel = CancellationToken::new();
    let computer = Arc::clone(&rig.computer);
    let act = computer.act(CHAT, &look, press(&["e1"]), false, &cancel);
    let (acted, cancelled_at) = tokio::join!(soon(act), async {
        rig.until_report("posted=1").await;
        cancel.cancel();
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap()
    });
    assert_eq!(acted.unwrap().outcomes[0].status, OutcomeStatus::Unknown);
    poll(async || !rig.tell("report").await.contains("stopped=never")).await;
    let report = rig.tell("report").await;
    let stopped = report.rsplit('=').next().unwrap().parse::<u128>().unwrap();
    let took = stopped.saturating_sub(cancelled_at.as_millis());
    assert!(took < 250, "{took} ms");
    assert!(report.contains("sign=true"), "the grant stays: {report}");
}

#[tokio::test]
#[ignore = "needs the Swift helper: scripts/test-with-daemon.sh"]
async fn what_happens_at_the_mac_reaches_the_daemon() {
    let mut rig = Rig::start().await;
    rig.grant().await;
    rig.tell("take-over").await;
    assert_eq!(rig.look().await, Err(ComputerError::PersonTookOver));
    // The takeover runs out by itself.
    poll(async || rig.look().await.is_ok()).await;
    for (command, reason) in [
        ("quit-app", StopReason::AppQuit),
        ("stop", StopReason::Person),
        ("lock", StopReason::ScreenLocked),
    ] {
        rig.grant().await;
        assert!(rig.tell(command).await.starts_with("sign=false"));
        rig.until_lost(reason).await;
        rig.computer.person_spoke(CHAT);
    }
    rig.tell("lose-permission").await;
    let missing = vec![ComputerPermission::ScreenRecording];
    let state = rig.computer.check("new").await;
    assert_eq!(state, ComputerState::PermissionMissing { missing });
}

#[tokio::test]
#[ignore = "needs the Swift helper: scripts/test-with-daemon.sh"]
async fn the_grant_lives_on_heartbeats_and_ends_with_the_chats_process() {
    let mut rig = Rig::start().await;
    rig.grant().await;
    // Longer than the silence either side bears.
    let (seven, one) = (Duration::from_secs(7), Duration::from_secs(1));
    let looks = poll_until(seven, one, async || rig.look().await.is_err());
    looks.await.expect_err("the grant ended");
    rig.process.cancel();
    rig.until_report("sign=false").await;
    rig.until_lost(StopReason::ProcessEnded).await;
}
