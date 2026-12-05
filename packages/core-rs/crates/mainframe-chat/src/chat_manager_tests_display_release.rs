//! The idle display release end to end on a real `ChatManager`: the production
//! scanner, `ChatRelease`, the chat-surface notice, and the rebuild from the raw
//! history that stays in memory. Synthetic messages only.

use super::*;
use crate::chat_surface::{ChatSurface, ChatSurfaceEvent};
use crate::chat_viewers::ChatViewers;
use crate::idle_offload::ChatOffload;
use crate::idle_release::ChatRelease;
use crate::idle_scanner::{DisplayReleaser as _, IDLE_THRESHOLD_MS, IdleSessionScanner};
use crate::test_support::FakeSession;
use mainframe_types::chat::{ChatMessage, ChatMessageType};
use mainframe_types::content::LeafContent;
use mainframe_types::settings_kv::SettingsKv as _;
use mainframe_types::time::now_ms;
use std::collections::HashSet;
use std::sync::atomic::Ordering;

const MINUTE: i64 = 60_000;

/// Records surface events; when `probe` is set, also whether the offload
/// claim was free as each release notice arrived.
#[derive(Default)]
struct Surface {
    events: Mutex<Vec<ChatSurfaceEvent>>,
    probe: std::sync::OnceLock<Arc<crate::lifecycle_manager::ChatLifecycleManager>>,
    claim_free_at_notice: Mutex<Vec<bool>>,
}

impl Surface {
    fn released(&self) -> usize {
        self.events
            .lock()
            .unwrap()
            .iter()
            .filter(
                |e| matches!(e, ChatSurfaceEvent::DisplayReleased { chat_id } if chat_id == "c1"),
            )
            .count()
    }

    /// The last display revision: whether it was a full delta, and its display.
    fn last_display(&self) -> Option<(bool, Vec<mainframe_types::display::DisplayMessage>)> {
        self.events
            .lock()
            .unwrap()
            .iter()
            .rev()
            .find_map(|e| match e {
                ChatSurfaceEvent::DisplayRevision { delta, .. } => {
                    Some((delta.full, delta.snapshot.materialize()))
                }
                _ => None,
            })
    }
}

impl ChatSurface for Surface {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        if let (ChatSurfaceEvent::DisplayReleased { chat_id }, Some(lifecycle)) =
            (&event, self.probe.get())
        {
            let free = lifecycle.try_claim_offload(chat_id).is_some();
            self.claim_free_at_notice.lock().unwrap().push(free);
        }
        self.events.lock().unwrap().push(event);
    }
}

type Hook = Box<dyn FnOnce() + Send>;

/// Chats on screen, and hooks that each run inside one later viewer check.
#[derive(Default)]
struct Viewers(
    Mutex<HashSet<String>>,
    Mutex<std::collections::VecDeque<Option<Hook>>>,
);

impl Viewers {
    /// Run `hook` inside the `nth` viewer check from now (0 is the next).
    fn at_check(&self, nth: usize, hook: impl FnOnce() + Send + 'static) {
        let mut hooks = self.1.lock().unwrap();
        let len = hooks.len().max(nth + 1);
        hooks.resize_with(len, || None);
        hooks[nth] = Some(Box::new(hook));
    }
}

impl ChatViewers for Viewers {
    fn is_viewed(&self, chat_id: &str) -> bool {
        let hook = self.1.lock().unwrap().pop_front().flatten();
        if let Some(hook) = hook {
            hook();
        }
        self.0.lock().unwrap().contains(chat_id)
    }
}

fn message(id: &str, r#type: ChatMessageType) -> ChatMessage {
    ChatMessage {
        id: id.to_string(),
        chat_id: "c1".to_string(),
        r#type,
        content: vec![MessageContent::Leaf(LeafContent::Text {
            text: format!("synthetic {id}"),
            parent_tool_use_id: None,
        })],
        timestamp: "2026-11-28T00:00:00Z".to_string(),
        metadata: None,
    }
}

struct Fixture {
    deps: Arc<FakeDeps>,
    mgr: ChatManager,
    surface: Arc<Surface>,
    viewers: Arc<Viewers>,
}

/// "c1": a cell last used `idle_ms` ago with its history in memory and a
/// projection built, the way a view leaves it. Its transcript on disk holds
/// only the user and assistant turns.
fn fixture_with(idle_ms: i64, spawned: bool, edit: impl FnOnce(&mut Chat)) -> Fixture {
    let mut chat = test_chat("c1");
    chat.vendor_session_id = Some("sess-1".to_string());
    edit(&mut chat);
    let deps = FakeDeps::with_chats(vec![chat.clone()]);
    let on_disk = vec![
        message("u1", ChatMessageType::User),
        message("a1", ChatMessageType::Assistant),
    ];
    *deps.adapters.history.lock().unwrap() = Some(on_disk.clone());
    let surface = Arc::new(Surface::default());
    let mgr = ChatManager::new(deps.clone()).with_chat_surface(surface.clone());
    mgr.dispose();
    let viewers = Arc::new(Viewers::default());
    mgr.attach_viewers(viewers.clone());
    let session = FakeSession::with_activity(spawned, Some(now_ms() - idle_ms));
    let mut active = ActiveChat::new(chat, Some(session));
    active.last_used_at = now_ms() - idle_ms;
    mgr.shared
        .active_chats
        .insert("c1".to_string(), Arc::new(Mutex::new(active)));
    {
        let mut messages = mgr.shared.messages.lock().unwrap();
        messages.pin("c1");
        messages.set("c1", on_disk);
        // A daemon-only row the transcript never holds.
        messages.append("c1", message("notice", ChatMessageType::System));
    }
    mgr.event_handler.emit_display("c1");
    assert!(mgr.shared.messages.lock().unwrap().has_projection("c1"));
    Fixture {
        deps,
        mgr,
        surface,
        viewers,
    }
}

fn fixture() -> Fixture {
    fixture_with(60 * MINUTE, false, |_| {})
}

/// One production scan pass: the real offloader, then the real releaser.
async fn scan(mgr: &ChatManager) {
    let offloader = Arc::new(ChatOffload::new(
        mgr.shared.active_chats.clone(),
        mgr.shared.permissions.clone(),
        mgr.shared.queued_refs.clone(),
        mgr.lifecycle.clone(),
        mgr.teardown.clone(),
    ));
    IdleSessionScanner::with_config(
        mgr.shared.active_chats.clone(),
        offloader,
        IDLE_THRESHOLD_MS,
        60_000,
        Arc::new(now_ms),
    )
    .with_releaser(Arc::new(releaser(mgr)))
    .scan()
    .await;
}

fn releaser(mgr: &ChatManager) -> ChatRelease {
    ChatRelease::new(mgr.shared.clone(), mgr.lifecycle.clone())
}

fn projected(mgr: &ChatManager) -> bool {
    mgr.shared.messages.lock().unwrap().has_projection("c1")
}

fn display_ids(snapshot: &ResumeSnapshot) -> Vec<String> {
    snapshot.messages.iter().map(|m| m.id.clone()).collect()
}

#[tokio::test]
async fn a_release_drops_the_projection_and_keeps_the_raw_history_without_reading_disk() {
    let f = fixture();
    let loads = f.deps.adapters.history_loads.load(Ordering::SeqCst);

    scan(&f.mgr).await;

    assert!(!projected(&f.mgr));
    assert_eq!(
        f.mgr
            .shared
            .messages
            .lock()
            .unwrap()
            .get("c1")
            .map(Vec::len),
        Some(3),
        "the raw list, daemon-only row included, stays in memory"
    );
    assert_eq!(f.surface.released(), 1, "the facade drops its revision log");
    f.mgr.get_resume_snapshot("c1").await;
    assert_eq!(
        f.deps.adapters.history_loads.load(Ordering::SeqCst),
        loads,
        "the rebuild reads no transcript"
    );
}

#[tokio::test]
async fn a_daemon_only_row_survives_the_release() {
    let f = fixture();

    scan(&f.mgr).await;
    let after = f.mgr.get_resume_snapshot("c1").await;

    assert!(
        display_ids(&after).iter().any(|id| id.contains("notice")),
        "{:?}",
        display_ids(&after)
    );
}

#[tokio::test]
async fn a_chat_with_a_live_cli_releases_its_display_too() {
    let f = fixture_with(60 * MINUTE, true, |_| {});

    scan(&f.mgr).await;

    assert!(
        !projected(&f.mgr),
        "nothing the CLI writes later can be lost"
    );
}

#[tokio::test]
async fn the_release_follows_the_idle_setting() {
    let short = fixture_with(11 * MINUTE, false, |_| {});
    scan(&short.mgr).await;
    assert!(!projected(&short.mgr), "the default is ten minutes");

    let recent = fixture_with(9 * MINUTE, false, |_| {});
    scan(&recent.mgr).await;
    assert!(projected(&recent.mgr));

    let longer = fixture_with(45 * MINUTE, false, |_| {});
    longer
        .deps
        .settings
        .set("general", "historyRelease.idleMinutes", "60")
        .await
        .unwrap();
    scan(&longer.mgr).await;
    assert!(projected(&longer.mgr), "an hour's setting keeps it");

    let never = fixture_with(110 * MINUTE, false, |_| {});
    never
        .deps
        .settings
        .set("general", "historyRelease.idleMinutes", "never")
        .await
        .unwrap();
    scan(&never.mgr).await;
    assert!(projected(&never.mgr), "never keeps it");
}

#[path = "chat_manager_tests_display_release_parity.rs"]
mod parity;
#[path = "chat_manager_tests_display_release_races.rs"]
mod races;
#[path = "chat_manager_tests_display_release_rules.rs"]
mod rules;
