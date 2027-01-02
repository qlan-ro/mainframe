use super::super::idle_compaction_tests::{compactor, fixture};
use super::super::idle_test_session::IdleTestSession;
use super::super::maintenance_queue_payload::tests::task;
use super::super::maintenance_queue_quiescence::tests::{claude, sent};
use super::*;
use crate::test_support::FakeDeps;
use mainframe_db::session_moves::{SourceMove, commit};
use std::sync::atomic::Ordering;

fn destination() -> SourceMove {
    SourceMove {
        move_id: "m1".into(),
        worker_id: "studio".into(),
        project_id: "remote".into(),
        fingerprint: "abc".into(),
        left_out: Vec::new(),
    }
}

fn record_move(deps: &FakeDeps) {
    let db = deps.store.idle_db.get().unwrap();
    db.call_blocking(|d| commit(d.connection(), "c", &destination()))
        .unwrap();
}

fn remove_bot(deps: &FakeDeps) {
    let db = deps.store.idle_db.get().unwrap();
    db.call_blocking(|d| {
        d.connection().execute(
            "INSERT INTO project_bots(id,project_id,name,coordinator,instructions,delegation,chat_id,created_at,removed_at)
             VALUES ('b','p1','Scout',0,'','ask','c','','now')",
            [],
        )?;
        Ok(())
    })
    .unwrap();
}

fn record_hand_over(deps: &FakeDeps) {
    use mainframe_db::person_handoffs::{Outgoing, keep, prepare, sent};
    let record = Outgoing {
        chat_id: "c".into(),
        project_id: "north".into(),
        owner_id: "ana".into(),
        recipient_id: "bo".into(),
        fingerprint: "f".into(),
        agreed: None,
        prepared: false,
        offer_id: None,
        chat_deleted: false,
    };
    let db = deps.store.idle_db.get().unwrap();
    db.call_blocking(move |d| {
        keep(d.connection(), &record)?;
        sent(d.connection(), "c", "offer")?;
        prepare(d.connection(), "c", "offer", "f", "{}")
    })
    .unwrap();
}

fn refused_as_moved<T: std::fmt::Debug>(result: Result<T, SendError>) -> bool {
    result.is_err_and(|error| error.to_string().contains("moved to another worker"))
}

/// The chat's agent starts a turn nobody asked for, as a timer does.
fn timer_fires(session: &IdleTestSession) {
    use mainframe_types::content::LeafContent;
    let sink = session.sink.lock_recover().clone().unwrap();
    let text = |text: &str| {
        vec![MessageContent::Leaf(LeafContent::Text {
            text: text.into(),
            parent_tool_use_id: None,
        })]
    };
    sink.on_message_partial("api", text("Woke"));
    sink.on_message(text("Woke up"), None);
}

fn live_task() -> mainframe_types::background_task::BackgroundTask {
    use mainframe_types::background_task::*;
    BackgroundTask {
        id: "task".into(),
        kind: BackgroundWorkKind::Bash,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "tool".into(),
        command: "cmd".into(),
        description: "Running".into(),
        output_path: None,
        started_at: 1,
        ended_at: None,
        status: BackgroundTaskStatus::Running,
        last_output_line: None,
        summary: None,
        usage: None,
        recovered: None,
        foreground: false,
        workflow_name: None,
        run_id: None,
        port: None,
    }
}

fn set_working(manager: &ChatManager) {
    let cell = manager.shared.active("c").unwrap();
    cell.lock_recover().chat.process_state = Some(Some(ProcessState::Working));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_send_waiting_on_the_move_reaches_the_source_only_if_the_move_is_abandoned() {
    for committed in [true, false] {
        let (manager, deps, session) = fixture(claude()).await;
        let guard = manager.lock_idle_for_move("c").await.unwrap();
        let mut send = std::pin::pin!(manager.send_message("c", "late", None, None));
        std::future::poll_fn(|cx| {
            assert!(
                send.as_mut().poll(cx).is_pending(),
                "the send waits for the move"
            );
            std::task::Poll::Ready(())
        })
        .await;
        if committed {
            record_move(&deps);
        }
        drop(guard);
        let sent_late = send.await;
        assert_eq!(refused_as_moved(sent_late), committed);
        let expected: &[&str] = if committed { &[] } else { &["late"] };
        assert_eq!(sent(&session), expected, "committed={committed}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_moved_source_refuses_every_input_and_keeps_its_history() {
    let mut fake = claude();
    fake.can_steer = true;
    let (manager, deps, session) = fixture(fake).await;
    drop(manager.lock_idle_for_move("c").await.unwrap());
    record_move(&deps);

    let restarted = Arc::new(ChatManager::new(deps.clone()));
    restarted.dispose();
    for manager in [&manager, &restarted] {
        assert!(refused_as_moved(
            manager.send_message("c", "hi", None, None).await
        ));
        let results = task();
        let result = manager.enqueue_task_result("c", "done", "Review", &results);
        assert!(refused_as_moved(result.await));
        assert!(refused_as_moved(
            manager.resume_maintenance_queue("c").await
        ));
    }
    set_working(&manager);
    assert!(refused_as_moved(manager.steer_message("c", "steer").await));

    assert!(sent(&session).is_empty());
    assert!(session.steered.lock_recover().is_empty());
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
    let history = manager.get_messages("c").await;
    assert!(format!("{history:?}").contains("Done"));
}

#[tokio::test]
async fn a_side_chat_neither_opens_during_the_move_nor_takes_messages_after_it() {
    let (manager, deps, _session) = fixture(claude()).await;
    let guard = manager.lock_idle_for_move("c").await.unwrap();
    let refused = manager.open_side_chat("c").await.unwrap_err();
    assert_eq!(refused, crate::chat_manager::OpenSideChatError::Moving);
    drop(guard);

    let side = manager.open_side_chat("c").await.unwrap();
    let guard = manager.lock_idle_for_move("c").await.unwrap();
    let waiting = manager.send_message(&side.id, "go on", None, None);
    record_move(&deps);
    drop(guard);
    assert!(refused_as_moved(waiting.await));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_busy_source_cannot_be_locked_for_a_move() {
    type Busy = fn(&ChatManager, &FakeDeps) -> Option<Box<dyn Send>>;
    let cases: [(&str, Busy); 4] = [
        ("working", |manager, _| {
            set_working(manager);
            None
        }),
        ("compacting", |manager, _| {
            let claim = manager.lifecycle.try_claim_maintenance("c").unwrap();
            Some(Box::new(claim))
        }),
        ("delegated work", |manager, _| {
            let cell = manager.shared.active("c").unwrap();
            let mut active = cell.lock_recover();
            active.chat.orchestration.active_child_ids = vec!["child".into()];
            None
        }),
        ("background tasks", |_, deps| {
            deps.emitter.live_tasks.lock_recover().push(live_task());
            None
        }),
    ];
    for (reason, make_busy) in cases {
        let (manager, deps, session) = fixture(claude()).await;
        let _busy = make_busy(&manager, &deps);
        let refused = manager.lock_idle_for_move("c").await;
        let message = refused.map(|_| ()).unwrap_err().to_string();
        assert!(message.contains(reason), "{reason}: {message}");
        assert!(sent(&session).is_empty());
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_queued_message_keeps_the_source_from_locking() {
    let (manager, _deps, _session) = fixture(claude()).await;
    manager
        .enqueue_maintenance_input("c", "held", None, None)
        .await
        .unwrap();
    let refused = manager.lock_idle_for_move("c").await.map(|_| ());
    assert!(refused.unwrap_err().to_string().contains("queued messages"));
}

#[tokio::test(flavor = "multi_thread")]
async fn idle_compaction_stays_out_of_a_source_being_moved_or_moved() {
    for (case, lock, commit) in [
        ("idle", false, false),
        ("locked", true, false),
        ("moved", false, true),
    ] {
        let (manager, deps, session) = fixture(IdleTestSession::new()).await;
        session.finish.notify_one();
        let guard = lock.then(|| manager.lock_idle_for_move("c"));
        let _guard = match guard {
            Some(locking) => Some(locking.await.unwrap()),
            None => None,
        };
        if commit {
            record_move(&deps);
        }
        compactor(&manager).evaluate("c").await;
        let compactions = session.requests.lock_recover().len();
        assert_eq!(compactions, usize::from(case == "idle"), "{case}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_committed_move_ends_the_source_session_and_keeps_its_history() {
    let (manager, deps, session) = fixture(claude()).await;
    let guard = manager.lock_idle_for_move("c").await.unwrap();
    record_move(&deps);
    session.inner.fail_kill.store(true, Ordering::SeqCst);
    manager.stop_moved_source("c", &guard).await;
    assert!(manager.session_is_spawned("c"), "a later try can stop it");
    session.inner.fail_kill.store(false, Ordering::SeqCst);
    manager.stop_moved_source("c", &guard).await;
    assert_eq!(session.inner.kill_count.load(Ordering::SeqCst), 2);
    assert!(!manager.session_is_spawned("c"));
    let history = manager.get_messages("c").await;
    assert!(format!("{history:?}").contains("Done"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_turn_the_agent_starts_itself_is_refused_once_the_chat_is_read_only() {
    type Prepare = fn(&ChatManager, &FakeDeps);
    let cases: [(&str, Prepare, bool); 5] = [
        ("moved", |_, deps| record_move(deps), true),
        ("handed over", |_, deps| record_hand_over(deps), true),
        ("removed bot", |_, deps| remove_bot(deps), true),
        ("open", |_, _| {}, false),
        (
            "removed bot, turn already running",
            |manager, deps| {
                set_working(manager);
                remove_bot(deps);
            },
            false,
        ),
    ];
    for (case, prepare, refused) in cases {
        let (manager, deps, session) = fixture(claude()).await;
        prepare(&manager, &deps);
        timer_fires(&session);
        assert_eq!(manager.is_chat_working("c"), !refused, "{case}");
        let history = format!("{:?}", manager.get_messages("c").await);
        assert_eq!(history.contains("Woke up"), !refused, "{case}");
        let wait = std::time::Duration::from_millis(if refused { 5000 } else { 50 });
        let tick = std::time::Duration::from_millis(5);
        let killed = async || session.inner.kill_count.load(Ordering::SeqCst) > 0;
        let stopped = mainframe_runtime::test_support::poll_until(wait, tick, killed).await;
        assert_eq!(stopped.is_ok(), refused, "{case}");
    }
}

#[path = "source_move_rest_tests.rs"]
mod rest;
