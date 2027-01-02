//! Work that still runs or is scheduled: what rests, switches, moves or ends a
//! chat neither ends it unannounced nor leaves it behind.
use super::*;
use crate::idle_scanner::IDLE_THRESHOLD_MS;
use crate::test_support::FakeSession;
use mainframe_types::background_task::BackgroundTask;
use mainframe_types::sync::LockExt as _;
use mainframe_types::time::{now_iso8601, now_ms};
use serde_json::json;

fn fake_worktree() -> (tempfile::TempDir, String) {
    let dir = tempfile::TempDir::new().unwrap();
    std::fs::create_dir(dir.path().join(".git")).unwrap();
    let path = dir.path().to_string_lossy().into_owned();
    (dir, path)
}

fn chat_in(id: &str, worktree: Option<&str>) -> Chat {
    std::fs::create_dir_all("/tmp/test").unwrap();
    let mut chat = test_chat(id);
    chat.worktree_path = worktree.map(str::to_owned);
    chat.vendor_session_id = Some(format!("session-{id}"));
    chat
}

fn command(recovered: bool) -> BackgroundTask {
    serde_json::from_value(json!({"id": "b1", "kind": "bash", "toolName": "Bash",
        "toolUseId": "use-b1", "command": "pnpm test", "description": "Tests", "startedAt": 1,
        "status": "running", "recovered": recovered}))
    .unwrap()
}

/// A timer the agent set just now.
fn wakeup() -> Vec<ChatMessage> {
    let row = |kind: &str, block: serde_json::Value| {
        serde_json::from_value(json!({"id": kind, "chatId": "c1", "type": kind,
            "timestamp": now_iso8601(), "content": [block]}))
        .unwrap()
    };
    vec![
        row(
            "assistant",
            json!({"type": "tool_use", "id": "w", "name": "ScheduleWakeup",
            "input": {"delaySeconds": 3600, "prompt": "Check the build"}}),
        ),
        row(
            "tool_result",
            json!({"type": "tool_result", "toolUseId": "w", "content": "ok", "isError": false}),
        ),
    ]
}

fn show(mgr: &ChatManager, messages: Vec<ChatMessage>) {
    mgr.shared.messages.lock_recover().set("c1", messages);
}

fn session() -> Arc<FakeSession> {
    FakeSession::with_activity(true, Some(now_ms() - IDLE_THRESHOLD_MS - 5_000))
}

fn manager(chats: Vec<Chat>) -> (Arc<FakeDeps>, ChatManager, Arc<FakeSession>) {
    let deps = FakeDeps::with_chats(chats.clone());
    *deps.workspace.has_launches.lock_recover() = true;
    let mgr = ChatManager::new(deps.clone());
    let session = session();
    seed_active(&mgr, "c1", chats[0].clone(), session.clone());
    (deps, mgr, session)
}

fn stopped(deps: &FakeDeps) -> Vec<String> {
    let calls = deps.workspace.stop_calls.lock_recover();
    calls.iter().map(|(_, folder)| folder.clone()).collect()
}

fn scope_released(deps: &FakeDeps) -> bool {
    let events = deps.events();
    events
        .iter()
        .any(|event| matches!(event, DaemonEvent::LaunchScopeReleased { .. }))
}

#[tokio::test]
async fn a_quiet_chat_keeps_its_session_while_work_runs_or_is_scheduled() {
    type Case = (&'static str, usize, fn(&FakeDeps, &ChatManager));
    let cases: [Case; 4] = [
        ("nothing runs", 1, |_, _| {}),
        ("a command runs", 0, |deps, _| {
            *deps.emitter.live_tasks.lock_recover() = vec![command(false)];
        }),
        ("a recovered command runs by itself", 1, |deps, _| {
            *deps.emitter.live_tasks.lock_recover() = vec![command(true)];
        }),
        ("a wake-up is set", 0, |_, mgr| show(mgr, wakeup())),
    ];
    for (case, kills, and) in cases {
        let (deps, mgr, session) = manager(vec![chat_in("c1", None)]);
        and(&deps, &mgr);

        mgr.scan_idle_sessions().await;

        assert_eq!(session.kills(), kills, "{case}");
    }
}

#[tokio::test]
async fn a_chat_with_background_work_changes_no_worktree() {
    type Case = (&'static str, fn(&FakeDeps, &FakeSession));
    let cases: [Case; 2] = [
        ("a tracked command", |deps, _| {
            *deps.emitter.live_tasks.lock_recover() = vec![command(false)];
        }),
        ("work only the provider knows", |_, session| {
            session.works.store(true, Ordering::SeqCst);
        }),
    ];
    for (case, and) in cases {
        let (_dir, wt) = fake_worktree();
        let (deps, mgr, session) = manager(vec![chat_in("c1", None)]);
        and(&deps, &session);

        let refused = mgr.attach_worktree("c1", &wt, None).await.unwrap_err();

        assert!(matches!(refused, ConfigError::BackgroundWork), "{case}");
        assert_eq!(session.kills(), 0, "{case}");
        *deps.emitter.live_tasks.lock_recover() = vec![command(true)];
        session.works.store(false, Ordering::SeqCst);
        mgr.attach_worktree("c1", &wt, None).await.unwrap();
    }
}

#[tokio::test]
async fn moving_a_chat_stops_the_servers_of_the_folder_only_it_used() {
    let (_old, old) = fake_worktree();
    let (_new, new) = fake_worktree();
    for (case, from, other, expected) in [
        ("alone in a worktree", Some(&old), None, vec![old.as_str()]),
        ("beside another chat", Some(&old), Some(&old), vec![]),
        ("alone in the project", None, Some(&old), vec!["/tmp/test"]),
    ] {
        let mut chats = vec![chat_in("c1", from.map(String::as_str))];
        chats.extend(other.map(|folder| chat_in("other", Some(folder))));
        let (deps, mgr, _session) = manager(chats);

        mgr.attach_worktree("c1", &new, None).await.unwrap();

        assert_eq!(stopped(&deps), expected, "{case}");
        assert!(!scope_released(&deps), "{case}: its terminals stay open");
    }
}

#[tokio::test]
async fn a_side_chat_does_not_hold_the_servers_its_parent_leaves() {
    let (_old, old) = fake_worktree();
    let (_new, new) = fake_worktree();
    let (deps, mgr, _session) = manager(vec![chat_in("c1", Some(&old))]);
    mgr.open_side_chat("c1").await.unwrap();

    mgr.attach_worktree("c1", &new, None).await.unwrap();

    assert_eq!(stopped(&deps), [old]);
}

#[tokio::test]
async fn continuing_in_the_project_stops_the_servers_of_the_deleted_worktree() {
    let gone = "/tmp/mainframe-test-deleted-worktree";
    let (deps, mgr, session) = manager(vec![chat_in("c1", Some(gone))]);
    session.works.store(true, Ordering::SeqCst);
    let refused = mgr.continue_in_project_root("c1").await.unwrap_err();
    assert!(matches!(refused, DegradedRecoveryError::BackgroundWork));
    assert!(stopped(&deps).is_empty() && session.kills() == 0);
    session.works.store(false, Ordering::SeqCst);

    mgr.continue_in_project_root("c1").await.unwrap();

    assert_eq!(stopped(&deps), [gone]);
    assert_eq!(
        *deps.workspace.tunnel_stop_calls.lock_recover(),
        [("p1".to_owned(), gone.to_owned())]
    );
}

#[tokio::test]
async fn discarding_a_temporary_chat_stops_the_servers_only_it_used() {
    let (_dir, wt) = fake_worktree();
    for (beside, expected) in [(false, vec![wt.as_str()]), (true, vec![])] {
        let mut temporary = chat_in("c1", Some(&wt));
        temporary.temporary = true;
        let mut chats = vec![temporary];
        chats.extend(beside.then(|| chat_in("other", Some(&wt))));
        let (deps, mgr, _session) = manager(chats);

        mgr.discard_chat("c1").await.unwrap();

        assert_eq!(stopped(&deps), expected, "beside={beside}");
    }
}

#[tokio::test]
async fn removing_a_project_spares_the_commands_of_another_in_the_same_folder() {
    let (_dir, wt) = fake_worktree();
    for (project, swept) in [("p2", false), ("p1", true)] {
        let mut other = chat_in("other", Some(&wt));
        other.project_id = project.into();
        let (deps, mgr, _session) = manager(vec![chat_in("c1", Some(&wt)), other]);

        mgr.remove_project("p1").await.unwrap();

        let order = deps.workspace.order.lock_recover().clone();
        let sweep = format!("kill:c1:{wt}");
        assert_eq!(order.contains(&sweep), swept, "{project}: {order:?}");
    }
}

#[tokio::test]
async fn a_side_chat_holds_the_move_while_it_works_and_stops_with_its_parent() {
    let (_deps, mgr, parent) = manager(vec![chat_in("c1", None)]);
    let side = mgr.open_side_chat("c1").await.unwrap();
    let side_session = session();
    seed_active(&mgr, &side.id, side.clone(), side_session.clone());
    side_session.works.store(true, Ordering::SeqCst);

    let refused = mgr.lock_idle_for_move("c1").await.unwrap_err().to_string();
    assert!(refused.contains("work in its side chat"), "{refused}");

    side_session.works.store(false, Ordering::SeqCst);
    let held = mgr.lock_idle_for_move("c1").await.unwrap();
    let key = format!("maintenance:{}", side.id);
    let input = mgr.handoff_locks.get(&key);
    assert!(input.try_lock().is_err(), "no message starts work now");
    mgr.stop_resting_source("c1", &held).await;
    drop(held);
    assert!(input.try_lock().is_ok());
    assert_eq!((parent.kills(), side_session.kills()), (1, 1));
}

#[tokio::test]
async fn a_command_from_before_a_restart_does_not_hold_a_move() {
    for recovered in [true, false] {
        let (deps, mgr, _session) = manager(vec![chat_in("c1", None)]);
        *deps.emitter.live_tasks.lock_recover() = vec![command(recovered)];
        assert_eq!(mgr.move_blocker("c1").unwrap().is_none(), recovered);
    }
}
