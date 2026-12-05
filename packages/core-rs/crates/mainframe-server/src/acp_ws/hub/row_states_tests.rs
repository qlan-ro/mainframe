use std::sync::mpsc;
use std::time::Duration;

use mainframe_types::display::{DisplayMessage, DisplayMessageType};

use super::*;

fn running(needs_you: bool) -> TurnRowState {
    TurnRowState {
        phase: TurnPhase::Running,
        end: None,
        needs_you,
    }
}

fn ended(end: Option<TurnEnd>) -> TurnRowState {
    TurnRowState {
        end,
        ..TurnRowState::ended()
    }
}

fn update(turn: &str, state: TurnRowState) -> (String, TurnRowState) {
    (turn.to_string(), state)
}

/// Apply one change to chat `c`, returning the updates it sent.
fn apply(rows: &RowStates, change: impl FnOnce(&mut ChatRows)) -> TurnUpdates {
    let mut sent = Vec::new();
    rows.change("c", change, |updates| sent = updates);
    sent
}

fn turn(id: &str) -> impl FnOnce(&mut ChatRows) {
    let id = id.to_string();
    move |rows| rows.revised(Some(id))
}

fn snapshot(generation: u64, last_turn: &str, running: bool) -> SnapshotRows<'static> {
    SnapshotRows {
        generation,
        last_turn: Some(last_turn.to_string()),
        open_gate: None,
        running,
    }
}

#[test]
fn a_turn_runs_asks_for_the_user_and_finishes() {
    let rows = RowStates::default();
    assert!(apply(&rows, turn("turn:u1")).is_empty());
    assert_eq!(
        apply(&rows, ChatRows::turn_started),
        [update("turn:u1", running(false))]
    );
    assert_eq!(
        apply(&rows, |r| r.gate_raised("req-1")),
        [update("turn:u1", running(true))]
    );
    // A second gate changes nothing the row shows.
    assert!(apply(&rows, |r| r.gate_raised("req-2")).is_empty());
    assert!(apply(&rows, |r| r.gate_resolved("req-1")).is_empty());
    assert_eq!(
        apply(&rows, |r| r.gate_resolved("req-2")),
        [update("turn:u1", running(false))]
    );
    assert_eq!(
        apply(&rows, |r| r.turn_finished(None, TurnEnd::Stopped)),
        [update("turn:u1", ended(Some(TurnEnd::Stopped)))]
    );
}

#[test]
fn a_new_turn_closes_the_one_that_showed_running() {
    let rows = RowStates::default();
    apply(&rows, turn("turn:u1"));
    apply(&rows, ChatRows::turn_started);
    apply(&rows, |r| r.turn_finished(None, TurnEnd::Finished));
    // The next turn's start can reach the hub before its prompt does: the
    // old turn shows running for a moment, then ends as it had.
    assert_eq!(
        apply(&rows, ChatRows::turn_started),
        [update("turn:u1", running(false))]
    );
    assert_eq!(
        apply(&rows, turn("turn:u2")),
        [
            update("turn:u1", ended(Some(TurnEnd::Finished))),
            update("turn:u2", running(false)),
        ]
    );
}

#[test]
fn a_prompt_before_its_start_sends_nothing_until_the_turn_runs() {
    let rows = RowStates::default();
    apply(&rows, turn("turn:u1"));
    apply(&rows, ChatRows::turn_started);
    apply(&rows, |r| r.turn_finished(None, TurnEnd::Finished));
    assert!(apply(&rows, turn("turn:u2")).is_empty());
    assert_eq!(
        apply(&rows, ChatRows::turn_started),
        [update("turn:u2", running(false))]
    );
}

#[test]
fn a_background_reply_runs_the_same_turn_again() {
    let rows = RowStates::default();
    apply(&rows, turn("turn:u1"));
    apply(&rows, ChatRows::turn_started);
    apply(&rows, |r| r.turn_finished(None, TurnEnd::Finished));
    assert_eq!(
        apply(&rows, ChatRows::turn_started),
        [update("turn:u1", running(false))]
    );
    assert_eq!(
        apply(&rows, |r| r.turn_finished(None, TurnEnd::Error)),
        [update("turn:u1", ended(Some(TurnEnd::Error)))]
    );
}

/// Finding 4: a run that finishes while the hub tracks the chat with no
/// listener binds its end to the turn it ran in, never to an older one.
#[test]
fn a_finish_binds_to_the_turn_it_ran_in() {
    let rows = RowStates::default();
    apply(&rows, turn("turn:u1"));
    apply(&rows, ChatRows::turn_started);
    apply(&rows, turn("turn:u2"));
    apply(&rows, |r| r.turn_finished(None, TurnEnd::Error));
    let stamp = rows.current("c");
    assert_eq!(stamp.state_of("turn:u2"), ended(Some(TurnEnd::Error)));
    assert_eq!(stamp.state_of("turn:u1"), ended(None));
}

/// Untracked (no listener, no log) and with no display, the hub does not
/// know the turn a run ended in: the end stays unknown rather than going to
/// the turn the hub learns next.
#[test]
fn an_untracked_finish_without_a_display_stays_unknown() {
    let rows = RowStates::default();
    apply(&rows, turn("turn:u1"));
    rows.quietly("c", ChatRows::untracked);
    apply(&rows, ChatRows::turn_started);
    apply(&rows, |r| r.turn_finished(None, TurnEnd::Stopped));
    let generation = rows.generation("c");
    let stamp = rows.snapshot_stamp("c", snapshot(generation, "turn:u3", false), |_| false);
    assert_eq!(stamp.last_turn.as_deref(), Some("turn:u3"));
    assert_eq!(stamp.state, ended(None));
    assert_eq!(stamp.state_of("turn:u1"), ended(None));
}

fn display(messages: &[(&str, DisplayMessageType)]) -> DisplaySnapshot {
    DisplaySnapshot::new(
        messages
            .iter()
            .map(|(id, kind)| DisplayMessage {
                id: id.to_string(),
                chat_id: "c".to_string(),
                r#type: *kind,
                content: Vec::new(),
                timestamp: "t".to_string(),
                metadata: None,
            })
            .collect(),
    )
}

/// Two prompts run before anyone attaches (no listener, no log): each end
/// is read against the turn the display shows when it ends, so the first
/// keeps its stop when a snapshot later names the second.
#[test]
fn two_unattended_runs_keep_their_own_ends_when_a_client_attaches() {
    use DisplayMessageType::{Assistant, User};
    let rows = RowStates::default();
    rows.watch_display("c", &display(&[("u1", User)]));
    apply(&rows, ChatRows::turn_started);
    let first = rows.displayed_last_turn("c");
    apply(&rows, |r| r.turn_finished(first, TurnEnd::Stopped));
    rows.watch_display(
        "c",
        &display(&[("u1", User), ("a1", Assistant), ("u2", User)]),
    );
    apply(&rows, ChatRows::turn_started);
    let second = rows.displayed_last_turn("c");
    apply(&rows, |r| r.turn_finished(second, TurnEnd::Finished));
    let generation = rows.generation("c");
    let stamp = rows.snapshot_stamp("c", snapshot(generation, "turn:u2", false), |_| false);
    assert_eq!(stamp.state, ended(Some(TurnEnd::Finished)));
    assert_eq!(stamp.state_of("turn:u1"), ended(Some(TurnEnd::Stopped)));
}

/// Finding 5: a resume whose snapshot was read before a revision cannot
/// move the chat's last turn backwards.
#[test]
fn a_delayed_snapshot_never_rewinds_the_last_turn() {
    let rows = RowStates::default();
    apply(&rows, turn("turn:u1"));
    let before = rows.generation("c");
    apply(&rows, turn("turn:u2"));
    apply(&rows, ChatRows::turn_started);
    let stamp = rows.snapshot_stamp("c", snapshot(before, "turn:u1", true), |_| false);
    assert_eq!(stamp.last_turn.as_deref(), Some("turn:u2"));
    assert_eq!(rows.current("c").last_turn.as_deref(), Some("turn:u2"));
    // A live update still names the turn the chat is on.
    assert_eq!(
        apply(&rows, |r| r.turn_finished(None, TurnEnd::Finished)),
        [update("turn:u2", ended(Some(TurnEnd::Finished)))]
    );
}

#[test]
fn a_snapshot_stamp_takes_the_chats_run_state_and_open_gate() {
    let rows = RowStates::default();
    apply(&rows, ChatRows::turn_started);
    let generation = rows.generation("c");
    let open = SnapshotRows {
        open_gate: Some("req-1"),
        ..snapshot(generation, "turn:u1", true)
    };
    assert_eq!(
        rows.snapshot_stamp("c", open, |_| false).state,
        running(true)
    );
    // The gate it recorded clears like any other.
    assert_eq!(
        apply(&rows, |r| r.gate_resolved("req-1")),
        [update("turn:u1", running(false))]
    );
    // A gate already resolved elsewhere is not recorded.
    let answered = SnapshotRows {
        open_gate: Some("req-2"),
        ..snapshot(generation, "turn:u1", false)
    };
    assert_eq!(
        rows.snapshot_stamp("c", answered, |_| true).state,
        ended(None)
    );
}

/// Finding 2: the updates a change makes are sent inside the chat's lock,
/// so a later change cannot reach any connection before them.
#[test]
fn a_later_change_waits_for_the_earlier_one_to_be_sent() {
    let rows = RowStates::default();
    apply(&rows, turn("turn:u1"));
    let (sent_tx, sent_rx) = mpsc::channel::<&'static str>();
    let (entered_tx, entered_rx) = mpsc::channel();
    let (release_tx, release_rx) = mpsc::channel::<()>();
    let (done_tx, done_rx) = mpsc::channel();
    std::thread::scope(|scope| {
        // Owned here, so a failed assertion below drops it and frees the raise.
        let release_tx = release_tx;
        let raise_sent = sent_tx.clone();
        scope.spawn(|| {
            rows.change(
                "c",
                |r| r.gate_raised("req-1"),
                move |_| {
                    entered_tx.send(()).unwrap();
                    release_rx.recv().unwrap();
                    raise_sent.send("raise").unwrap();
                },
            );
        });
        entered_rx.recv().unwrap();
        scope.spawn(|| {
            rows.change(
                "c",
                |r| r.gate_resolved("req-1"),
                move |_| sent_tx.send("resolve").unwrap(),
            );
            done_tx.send(()).unwrap();
        });
        assert!(
            done_rx.recv_timeout(Duration::from_millis(200)).is_err(),
            "the resolve was sent while the raise was still being sent"
        );
        release_tx.send(()).unwrap();
    });
    let order: Vec<_> = sent_rx.try_iter().collect();
    assert_eq!(order, ["raise", "resolve"]);
}

#[test]
fn a_cleared_or_ended_chat_starts_over() {
    let rows = RowStates::default();
    apply(&rows, turn("turn:u1"));
    apply(&rows, ChatRows::turn_started);
    rows.quietly("c", ChatRows::cleared);
    assert!(rows.current("c").last_turn.is_none());
    rows.forget("c");
    assert_eq!(rows.current("c").state, TurnRowState::ended());
}
