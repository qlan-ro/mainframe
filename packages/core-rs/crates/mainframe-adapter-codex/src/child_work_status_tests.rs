//! A child adopted after the unowned record overflowed, settled only by a
//! current, recognised `thread/read` status.
use super::*;

#[test]
fn the_65th_unknown_thread_is_busy_once_adopted_until_its_status_is_read() {
    let counts = Arc::new(Counts::default());
    let sink: Arc<dyn SessionSink> = counts.clone();
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    };
    let strangers: Vec<_> = (0..64).map(|n| started(&format!("t{n}"), "x")).collect();
    feed(&mut state, &sink, &strangers);
    // The record is full: the 65th thread's start is not kept.
    feed(
        &mut state,
        &sink,
        &[started("late", "c1"), card_opened("late")],
    );
    assert_eq!(state.input_quiescence(), InputQuiescence::Busy);
    assert_eq!(state.children_to_reconcile, [("late".to_owned(), 1)]);

    // The server says it finished.
    reconcile("late", 1, Ok(Some("idle")), &sink, &mut state);
    assert_eq!(state.input_quiescence(), InputQuiescence::Quiet);
    assert_eq!(counts.wakes.load(Ordering::SeqCst), 1);
}

/// A child adopted after the record overflowed, busy until its status read
/// (generation 1) answers.
fn overflowed_child() -> CodexSessionState {
    let sink: Arc<dyn SessionSink> = Arc::new(Counts::default());
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    };
    let strangers: Vec<_> = (0..64).map(|n| started(&format!("t{n}"), "x")).collect();
    feed(&mut state, &sink, &strangers);
    feed(
        &mut state,
        &sink,
        &[started("late", "c1"), card_opened("late")],
    );
    assert_eq!(state.input_quiescence(), InputQuiescence::Busy);
    state
}

#[test]
fn an_active_unknown_or_missing_status_leaves_the_child_busy() {
    let sink: Arc<dyn SessionSink> = Arc::new(Counts::default());
    for status in [Some("active"), Some("paused"), None] {
        let mut state = overflowed_child();
        reconcile("late", 1, Ok(status), &sink, &mut state);
        assert_eq!(
            state.input_quiescence(),
            InputQuiescence::Busy,
            "{status:?}"
        );
    }
    // An unknown live status does not settle a tracked child either.
    let mut state = state_with_child();
    feed(&mut state, &sink, &[status("child", "active")]);
    assert_eq!(
        feed(&mut state, &sink, &[status("child", "paused")]),
        InputQuiescence::Busy
    );
}

#[test]
fn a_failed_or_timed_out_status_read_leaves_the_child_busy() {
    let sink: Arc<dyn SessionSink> = Arc::new(Counts::default());
    let mut state = overflowed_child();
    let timeout = "Request thread/read (id=7) timed out after 30000ms";
    reconcile("late", 1, Err(timeout), &sink, &mut state);
    assert_eq!(state.input_quiescence(), InputQuiescence::Busy);
}

#[test]
fn a_status_read_superseded_by_a_newer_lifecycle_event_is_discarded() {
    let sink: Arc<dyn SessionSink> = Arc::new(Counts::default());
    let mut state = overflowed_child();
    // The child settles and starts again while the read is in flight; the
    // read's idle answer predates the new turn.
    feed(
        &mut state,
        &sink,
        &[completed("late", "c1"), started("late", "c2")],
    );
    reconcile("late", 1, Ok(Some("idle")), &sink, &mut state);
    assert_eq!(state.input_quiescence(), InputQuiescence::Busy);
    assert_eq!(
        feed(&mut state, &sink, &[completed("late", "c2")]),
        InputQuiescence::Quiet
    );
}

#[test]
fn child_work_does_not_hold_turn_only_input() {
    let mut state = overflowed_child();
    assert_eq!(state.input_quiescence(), InputQuiescence::Busy);
    assert_eq!(state.turn_quiescence(), InputQuiescence::Quiet);
    state.turn_start_pending = true;
    assert_eq!(state.turn_quiescence(), InputQuiescence::Busy);
    state.turn_start_pending = false;
    state.current_turn_id = Some("follow-up".into());
    assert_eq!(state.turn_quiescence(), InputQuiescence::Busy);
}
