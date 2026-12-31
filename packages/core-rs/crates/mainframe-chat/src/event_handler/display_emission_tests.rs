use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::Duration;

use super::display_pace::Lane;
use super::tests::{Harness, cell, result};
use super::*;
use crate::chat_manager::construct::Collaborators;
use crate::test_support::{FakeDeps, FakeSession, test_chat};
use mainframe_display::incremental::IncrementalProjector;
use mainframe_types::adapter::{ControlBehavior, ControlResponse};

/// Writes down what clients were told, in order. After each event other than
/// an update, the chat rests.
struct Ledger {
    deps: Arc<FakeDeps>,
    lane: Arc<Mutex<Lane>>,
    entries: Mutex<Vec<String>>,
}

impl Ledger {
    fn position(&self, wanted: &str) -> Option<usize> {
        let entries = self.entries.lock_recover();
        entries.iter().position(|entry| entry.contains(wanted))
    }
}

impl ChatSurface for Ledger {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        let entry = match event {
            ChatSurfaceEvent::DisplayRevision { delta, .. } => {
                format!("{:?}", delta.snapshot.materialize())
            }
            other => {
                rest(&self.lane);
                format!("{other:?}")
            }
        };
        let mut entries = self.entries.lock_recover();
        entries.extend(self.deps.events().iter().map(|event| format!("{event:?}")));
        self.deps.clear_events();
        entries.push(entry);
    }
}

fn rest(lane: &Mutex<Lane>) {
    let cost = Duration::from_secs(60);
    lane.lock_recover().sent(Instant::now(), cost, 7_000);
}

fn say(sink: &Arc<dyn SessionSink>, text: &str) {
    let leaf = LeafContent::Text {
        text: text.into(),
        parent_tool_use_id: None,
    };
    sink.on_message(vec![MessageContent::Leaf(leaf)], None);
}

fn request(id: &str) -> ControlRequest {
    ControlRequest {
        request_id: id.into(),
        tool_name: "Bash".into(),
        tool_use_id: format!("tool-{id}"),
        input: HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

fn allow(id: &str) -> ControlResponse {
    ControlResponse {
        request_id: id.into(),
        tool_use_id: format!("tool-{id}"),
        tool_name: None,
        behavior: ControlBehavior::Allow,
        updated_input: None,
        question_answers: None,
        updated_permissions: None,
        message: None,
        execution_mode: None,
        clear_context: None,
        scope: None,
    }
}

/// Nothing yields to the runtime while an update is held, so only the event
/// that follows it can send it.
#[tokio::test]
async fn a_held_update_goes_out_before_the_event_that_follows_it() {
    let mut deps = FakeDeps::default();
    deps.store.insert(test_chat("c1"));
    deps.adapters.projector_factory = Some(|| Box::<IncrementalProjector>::default());
    let deps = Arc::new(deps);
    let shared = ChatShared::new(deps.clone());
    let chat = Collaborators::build(&shared, &Arc::new(OnceLock::new()));
    let active = cell(ProcessState::Working, Some(now_ms()));
    active.lock_recover().session = Some(Arc::new(FakeSession {
        spawned: true,
        ..FakeSession::default()
    }));
    shared.active_chats.insert("c1".into(), active);
    let lane = chat.event_handler.display.lanes.of("c1");
    let ledger = Arc::new(Ledger {
        deps,
        lane: lane.clone(),
        entries: Mutex::default(),
    });
    let sink = chat.event_handler.build_sink("c1", None);
    chat.event_handler.set_chat_surface(ledger.clone());
    let say_held = |text: &str| {
        rest(&lane);
        say(&sink, text);
        assert_eq!(ledger.position(text), None, "{text} was not held");
    };
    let in_order = |first: &str, then: &str| {
        let shown = ledger.position(first).expect("the update is lost");
        assert!(Some(shown) < ledger.position(then), "{first}, then {then}");
    };

    sink.on_permission(request("first"));
    say_held("the second call");
    sink.on_permission(request("second"));
    let answers = chat.permission_handler;
    let answer = |id| answers.respond_to_permission("c1", allow(id));
    answer("first").await.unwrap();
    in_order("the second call", "tool-second");
    answer("second").await.unwrap();

    say_held("the last words");
    sink.on_result(result("success", Some(false)));
    in_order("the last words", "reason: Some(Completed)");
    in_order("the last words", "TurnFinished");
    in_order("TurnFinished", "turnDurationMs");
}

/// Keeps the update of chat `slow` until told to let go.
struct SlowViewer {
    seen: Mutex<Sender<String>>,
    let_go: Mutex<Receiver<()>>,
}

impl ChatSurface for SlowViewer {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        let ChatSurfaceEvent::DisplayRevision { chat_id, .. } = event else {
            return;
        };
        self.seen.lock_recover().send(chat_id.clone()).unwrap();
        if chat_id == "slow" {
            self.let_go.lock_recover().recv().unwrap();
        }
    }
}

#[test]
fn a_chat_busy_with_an_update_does_not_hold_up_another() {
    let slow = Arc::new(Mutex::new(ActiveChat::new(test_chat("slow"), None)));
    let other = Arc::new(Mutex::new(ActiveChat::new(test_chat("other"), None)));
    let h = Harness::new(slow);
    h.shared.active_chats.insert("other".into(), other);
    let (seen, updates) = channel();
    let (release, let_go) = channel();
    h.handler.set_chat_surface(Arc::new(SlowViewer {
        seen: Mutex::new(seen),
        let_go: Mutex::new(let_go),
    }));
    let next = || updates.recv_timeout(Duration::from_secs(10));

    std::thread::scope(|threads| {
        let show = |chat: &str| {
            let sink = h.sink(chat);
            threads.spawn(move || say(&sink, "hello"));
        };
        show("slow");
        assert_eq!(next().as_deref(), Ok("slow"));
        show("other");
        let shown = next();
        release.send(()).unwrap();
        assert_eq!(shown.as_deref(), Ok("other"));
    });
}
