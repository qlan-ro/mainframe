use super::*;

fn emit(s: &ClaudeSession, event: Value) {
    crate::events::handle_stdout(s, format!("{event}\n").as_bytes(), &NullSink);
}

fn start_turn(s: &ClaudeSession) {
    emit(
        s,
        json!({ "type": "system", "subtype": "init", "session_id": "sess-1" }),
    );
}

fn end_turn(s: &ClaudeSession) {
    emit(s, json!({ "type": "result", "subtype": "success" }));
}

fn with_stdin(s: &ClaudeSession) -> (TestChild, mpsc::Receiver<Vec<u8>>) {
    let (child, ctrl) = test_child();
    s.set_child_for_test(child);
    let (tx, rx) = StdinTx::channel(64);
    s.set_stdin_for_test(Some(tx));
    (ctrl, rx)
}

fn acknowledge_interrupt(s: &ClaudeSession, rx: &mut mpsc::Receiver<Vec<u8>>) {
    let request = read_json(rx);
    assert_eq!(request["request"]["subtype"], "interrupt");
    emit(
        s,
        json!({
            "type": "control_response",
            "response": { "subtype": "success", "request_id": request["request_id"] }
        }),
    );
}

async fn interrupt(s: &ClaudeSession) {
    s.interrupt().await.unwrap();
    tokio::task::yield_now().await;
}

async fn signals_after(ctrl: &TestChild, secs: u64) -> Vec<Signal> {
    tokio::time::advance(Duration::from_secs(secs)).await;
    tokio::task::yield_now().await;
    ctrl.signals.lock().unwrap().clone()
}

#[tokio::test(start_paused = true)]
async fn result_cancels_both_interrupt_fallbacks() {
    let s = session();
    let (child, ctrl) = test_child();
    s.set_child_for_test(child);
    start_turn(&s);
    interrupt(&s).await;
    interrupt(&s).await;
    end_turn(&s);
    assert!(signals_after(&ctrl, 11).await.is_empty());
}

#[tokio::test(start_paused = true)]
async fn idle_interrupt_fallback_does_not_signal_the_next_turn() {
    let s = session();
    let (ctrl, mut rx) = with_stdin(&s);

    interrupt(&s).await;
    acknowledge_interrupt(&s, &mut rx);

    tokio::time::advance(Duration::from_secs(5)).await;
    s.send_message("next task".into(), Vec::new(), None)
        .await
        .unwrap();
    start_turn(&s);
    let signals = signals_after(&ctrl, 6).await;
    assert!(
        signals.is_empty(),
        "the idle Stop's SIGINT fallback fired into the next turn: {signals:?}"
    );
}

#[tokio::test(start_paused = true)]
async fn unacknowledged_idle_interrupt_does_not_signal_the_next_turn() {
    let s = session();
    let (ctrl, _rx) = with_stdin(&s);
    interrupt(&s).await;
    tokio::time::advance(Duration::from_secs(5)).await;
    s.send_message("next task".into(), Vec::new(), None)
        .await
        .unwrap();
    start_turn(&s);
    assert!(signals_after(&ctrl, 6).await.is_empty());
}

#[tokio::test(start_paused = true)]
async fn interrupted_turn_that_ended_does_not_signal_the_next_turn() {
    let s = session();
    let (ctrl, _rx) = with_stdin(&s);
    start_turn(&s);
    interrupt(&s).await;
    end_turn(&s);
    tokio::time::advance(Duration::from_secs(5)).await;
    s.send_message("next task".into(), Vec::new(), None)
        .await
        .unwrap();
    start_turn(&s);
    assert!(signals_after(&ctrl, 6).await.is_empty());
}

#[tokio::test(start_paused = true)]
async fn turn_ended_by_idle_state_does_not_leave_the_fallback_on_the_next_turn() {
    let s = session();
    let (ctrl, _rx) = with_stdin(&s);
    start_turn(&s);
    interrupt(&s).await;
    emit(
        &s,
        json!({ "type": "system", "subtype": "session_state_changed", "state": "idle" }),
    );
    tokio::time::advance(Duration::from_secs(5)).await;
    emit(
        &s,
        json!({ "type": "system", "subtype": "session_state_changed", "state": "running" }),
    );
    assert!(signals_after(&ctrl, 6).await.is_empty());
}

#[tokio::test(start_paused = true)]
async fn unanswered_interrupt_mid_turn_falls_back_to_sigint() {
    let s = session();
    let (child, ctrl) = test_child();
    s.set_child_for_test(child);
    start_turn(&s);
    interrupt(&s).await;
    assert_eq!(signals_after(&ctrl, 11).await, vec![Signal::Int]);
}

#[tokio::test(start_paused = true)]
async fn acknowledged_interrupt_whose_turn_keeps_running_still_falls_back() {
    let s = session();
    let (ctrl, mut rx) = with_stdin(&s);
    start_turn(&s);
    interrupt(&s).await;
    acknowledge_interrupt(&s, &mut rx);
    assert_eq!(signals_after(&ctrl, 11).await, vec![Signal::Int]);
}

#[tokio::test(start_paused = true)]
async fn repeated_interrupts_mid_turn_signal_once() {
    let s = session();
    let (ctrl, _rx) = with_stdin(&s);
    start_turn(&s);
    interrupt(&s).await;
    tokio::time::advance(Duration::from_secs(3)).await;
    interrupt(&s).await;
    assert!(signals_after(&ctrl, 8).await.is_empty());
    assert_eq!(signals_after(&ctrl, 3).await, vec![Signal::Int]);
}

#[tokio::test(start_paused = true)]
async fn interrupt_racing_a_written_prompt_targets_its_turn() {
    let s = session();
    let (ctrl, _rx) = with_stdin(&s);
    s.send_message("task".into(), Vec::new(), None)
        .await
        .unwrap();
    interrupt(&s).await;
    start_turn(&s);
    assert_eq!(signals_after(&ctrl, 11).await, vec![Signal::Int]);
}

#[tokio::test(start_paused = true)]
async fn interrupt_racing_a_written_prompt_spares_the_turn_after() {
    let s = session();
    let (ctrl, _rx) = with_stdin(&s);
    s.send_message("task".into(), Vec::new(), None)
        .await
        .unwrap();
    interrupt(&s).await;
    start_turn(&s);
    end_turn(&s);
    s.send_message("next".into(), Vec::new(), None)
        .await
        .unwrap();
    start_turn(&s);
    assert!(signals_after(&ctrl, 11).await.is_empty());
}

#[tokio::test(start_paused = true)]
async fn respawned_process_inside_the_window_is_not_signalled() {
    let s = session();
    let (old, old_ctrl) = test_child();
    s.set_child_for_test(old);
    start_turn(&s);
    interrupt(&s).await;
    s.process_exited(&NullSink);
    let (ctrl, _rx) = with_stdin(&s);
    start_turn(&s);
    assert!(signals_after(&ctrl, 11).await.is_empty());
    assert!(old_ctrl.signals.lock().unwrap().is_empty());
}

/// The targeted turn ends and the next starts while the fallback fires. Its
/// check and its signal must not straddle that change.
#[tokio::test(flavor = "multi_thread")]
async fn fallback_firing_across_a_turn_change_spares_the_next_turn() {
    let s = session();
    let (child, ctrl) = test_child();
    s.set_child_for_test(child.clone());
    start_turn(&s);
    let timer = tokio::spawn(std::future::pending::<()>());
    let id = timer.id();
    s.state().interrupt_timer = Some(timer);
    let fallback = crate::session::interrupt::InterruptFallback {
        quiescence: s.quiescence.clone(),
        state: s.state.clone(),
        turn: 1,
        child,
    };
    let held = s.state.lock().unwrap();
    let fire = tokio::task::spawn_blocking(move || fallback.fire(id));
    // Waiting for the session state lock, the fallback must already hold the turn.
    let deadline = std::time::Instant::now() + Duration::from_millis(500);
    // Held across many checks, not the instant a check takes it.
    let mut held_for = 0;
    while held_for < 10_000 && std::time::Instant::now() < deadline {
        held_for = if s.quiescence.try_lock().is_err() {
            held_for + 1
        } else {
            0
        };
        std::thread::yield_now();
    }
    let holds_turn = held_for == 10_000;
    if !holds_turn {
        let mut q = s.quiescence.lock().unwrap();
        let now = std::time::Instant::now();
        q.observe(&json!({ "type": "result", "subtype": "success" }), now);
        q.observe(&json!({ "type": "system", "subtype": "init" }), now);
    }
    drop(held);
    let fired = fire.await.unwrap();
    assert!(holds_turn || !fired, "SIGINT reached the next turn");
    assert_eq!(ctrl.signals.lock().unwrap().len(), usize::from(fired));
}
