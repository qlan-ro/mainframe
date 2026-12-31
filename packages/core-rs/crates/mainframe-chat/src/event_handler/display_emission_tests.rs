use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::Duration;

use super::tests::{Harness, cell, result};
use super::*;
use crate::test_support::test_chat;

/// Writes down what it was given.
#[derive(Default)]
struct Ledger(Mutex<Vec<String>>);

impl Ledger {
    fn position(&self, wanted: &str) -> Option<usize> {
        let entries = self.0.lock_recover();
        entries.iter().position(|entry| entry.contains(wanted))
    }
}

impl ChatSurface for Ledger {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        let entry = match event {
            ChatSurfaceEvent::DisplayRevision { delta, .. } => {
                format!("{:?}", delta.snapshot.materialize())
            }
            ChatSurfaceEvent::TurnFinished { .. } => "the turn's end".into(),
            _ => return,
        };
        self.0.lock_recover().push(entry);
    }
}

fn say(sink: &Arc<dyn SessionSink>, text: &str) {
    let leaf = LeafContent::Text {
        text: text.into(),
        parent_tool_use_id: None,
    };
    sink.on_message(vec![MessageContent::Leaf(leaf)], None);
}

/// Nothing yields to the runtime, so only the turn's end can send the update.
#[tokio::test]
async fn a_held_update_goes_out_before_the_end_of_its_turn() {
    let h = Harness::new(cell(ProcessState::Working, None));
    let sink = h.sink("c1");
    let ledger = Arc::new(Ledger::default());
    h.handler.set_chat_surface(ledger.clone());
    let lane = h.handler.display.lanes.of("c1");
    let cost = Duration::from_secs(60);
    lane.lock_recover().sent(Instant::now(), cost, 7_000);

    say(&sink, "the last words");
    assert_eq!(ledger.position("the last words"), None, "it was not held");

    sink.on_result(result("success", Some(false)));
    let words = ledger
        .position("the last words")
        .expect("the update is lost");
    assert!(Some(words) < ledger.position("the turn's end"));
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
