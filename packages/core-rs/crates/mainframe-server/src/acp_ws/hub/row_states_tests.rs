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

#[test]
fn a_turn_runs_asks_for_the_user_and_finishes() {
    let rows = RowStates::default();
    assert!(rows.last_turn("c", Some("turn:u1".into())).is_empty());
    assert_eq!(
        rows.turn_started("c"),
        [update("turn:u1", running(false))]
    );
    assert_eq!(
        rows.gate_raised("c", "req-1"),
        [update("turn:u1", running(true))]
    );
    // A second gate changes nothing the row shows.
    assert!(rows.gate_raised("c", "req-2").is_empty());
    assert!(rows.gate_resolved("c", "req-1").is_empty());
    assert_eq!(
        rows.gate_resolved("c", "req-2"),
        [update("turn:u1", running(false))]
    );
    assert_eq!(
        rows.turn_finished("c", TurnEnd::Stopped),
        [update("turn:u1", ended(Some(TurnEnd::Stopped)))]
    );
}

#[test]
fn a_new_turn_closes_the_one_that_showed_running() {
    let rows = RowStates::default();
    rows.last_turn("c", Some("turn:u1".into()));
    rows.turn_started("c");
    rows.turn_finished("c", TurnEnd::Finished);
    // The next turn's start can reach the hub before its prompt does: the
    // old turn shows running for a moment, then ends as it had.
    assert_eq!(
        rows.turn_started("c"),
        [update("turn:u1", running(false))]
    );
    assert_eq!(
        rows.last_turn("c", Some("turn:u2".into())),
        [
            update("turn:u1", ended(Some(TurnEnd::Finished))),
            update("turn:u2", running(false)),
        ]
    );
}

#[test]
fn a_prompt_before_its_start_sends_nothing_until_the_turn_runs() {
    let rows = RowStates::default();
    rows.last_turn("c", Some("turn:u1".into()));
    rows.turn_started("c");
    rows.turn_finished("c", TurnEnd::Finished);
    assert!(rows.last_turn("c", Some("turn:u2".into())).is_empty());
    assert_eq!(
        rows.turn_started("c"),
        [update("turn:u2", running(false))]
    );
}

#[test]
fn a_background_reply_runs_the_same_turn_again() {
    let rows = RowStates::default();
    rows.last_turn("c", Some("turn:u1".into()));
    rows.turn_started("c");
    rows.turn_finished("c", TurnEnd::Finished);
    assert_eq!(
        rows.turn_started("c"),
        [update("turn:u1", running(false))]
    );
    assert_eq!(
        rows.turn_finished("c", TurnEnd::Error),
        [update("turn:u1", ended(Some(TurnEnd::Error)))]
    );
}

#[test]
fn a_snapshot_stamp_reads_the_snapshot_and_the_hub() {
    let rows = RowStates::default();
    let idle = rows.stamp("c", Some("turn:u1".into()), false, false);
    assert_eq!(idle.state, ended(None));
    let asking = rows.stamp("c", Some("turn:u1".into()), true, true);
    assert_eq!(asking.state, running(true));
    rows.turn_started("c");
    rows.turn_finished("c", TurnEnd::Finished);
    let finished = rows.stamp("c", Some("turn:u1".into()), false, false);
    assert_eq!(finished.state, ended(Some(TurnEnd::Finished)));
    // The end belongs to the turn it was seen on, not to a later one.
    let later = rows.stamp("c", Some("turn:u2".into()), false, false);
    assert_eq!(later.state, ended(None));
    assert_eq!(rows.current("c").last_turn.as_deref(), Some("turn:u2"));
}

#[test]
fn a_cleared_or_ended_chat_starts_over() {
    let rows = RowStates::default();
    rows.last_turn("c", Some("turn:u1".into()));
    rows.turn_started("c");
    rows.cleared("c");
    assert!(rows.current("c").last_turn.is_none());
    rows.forget("c");
    assert_eq!(rows.current("c").state, TurnRowState::ended());
}
