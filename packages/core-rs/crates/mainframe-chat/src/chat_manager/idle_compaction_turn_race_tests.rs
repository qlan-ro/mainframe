use super::idle_compaction_tests::{compactor, fixture};
use super::idle_test_session::IdleTestSession;
use super::*;
use crate::test_support::FakeDeps;
use mainframe_types::{adapter::SessionResult, sync::LockExt as _};

fn success() -> SessionResult {
    SessionResult {
        cut_off: None,
        total_cost_usd: Some(1.0),
        context_tokens: Some(30_000),
        usage: None,
        subtype: Some("success".into()),
        is_error: Some(false),
        result: None,
    }
}

fn start_turn(manager: &ChatManager) {
    let cell = manager.shared.active("c").unwrap();
    let mut active = cell.lock_recover();
    active.chat.process_state = Some(Some(ProcessState::Working));
    active.turn_started_at = Some(now_ms());
}

/// Parks the idle DB actor, which `eligible`'s `idle_run_get` queues on.
fn block_idle_db(deps: &FakeDeps) -> std::sync::mpsc::Sender<()> {
    let db = deps.store.idle_db.get().unwrap().clone();
    let (started_tx, started_rx) = std::sync::mpsc::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();
    tokio::task::spawn_blocking(move || {
        let _ = db.call_blocking(move |_| {
            started_tx.send(()).unwrap();
            let _ = release_rx.recv();
            Ok(())
        });
    });
    started_rx.recv().unwrap();
    release_tx
}

async fn bounded_wait(done: impl Fn() -> bool) {
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(500);
    while !done() && std::time::Instant::now() < deadline {
        tokio::task::yield_now().await;
    }
}

async fn finish_turn(race_with_evaluation: bool) -> ActiveChat {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    start_turn(&manager);
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    let mut parked = None;
    if race_with_evaluation {
        let release = block_idle_db(&deps);
        let c = compactor(&manager);
        let worker = tokio::spawn(async move { c.evaluate("c").await });
        // Bounded: a fixed evaluate refuses the claim instead of parking on it.
        bounded_wait(|| manager.shared.maintenance.active("c") || worker.is_finished()).await;
        parked = Some((release, worker));
    }
    // Off the runtime: handle_result may itself queue on the parked actor.
    let result = tokio::task::spawn_blocking(move || sink.on_result(success()));
    if let Some((release, worker)) = parked {
        bounded_wait(|| result.is_finished()).await;
        release.send(()).unwrap();
        worker.await.unwrap();
    }
    result.await.unwrap();
    manager.shared.active("c").unwrap().lock_recover().clone()
}

#[tokio::test(flavor = "multi_thread")]
async fn turn_result_during_idle_evaluation_still_finishes_the_turn() {
    let active = finish_turn(true).await;
    assert_eq!(
        active.chat.process_state,
        Some(Some(ProcessState::Idle)),
        "a real turn's result arriving while an idle evaluation holds the maintenance claim was dropped"
    );
    assert!(active.turn_started_at.is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn turn_result_without_idle_evaluation_finishes_the_turn() {
    let active = finish_turn(false).await;
    assert_eq!(active.chat.process_state, Some(Some(ProcessState::Idle)));
    assert!(active.turn_started_at.is_none());
}

#[path = "idle_compaction_turn_yield_tests.rs"]
mod turn_yield;
