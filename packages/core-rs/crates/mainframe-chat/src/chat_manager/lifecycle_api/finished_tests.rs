//! A session an agent started is archived unasked only once it is over, and never one the person holds.
use super::*;
use crate::test_support::{FakeDeps, FakeSession, test_chat};
use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::{ChatMessage, ChatStatus};

fn started() -> Chat {
    let mut chat = test_chat("c1");
    chat.status = ChatStatus::Active;
    chat.orchestration.created_by_chat_id = Some("lead".into());
    chat.worktree_path = Some("/work/tree".into());
    chat
}

fn world(chat: Chat) -> (ChatManager, Arc<FakeDeps>) {
    let mut chats = vec![chat.clone()];
    if let Some(id) = &chat.side_chat_id {
        let mut side = test_chat(id);
        side.temporary = true;
        side.parent_chat_id = Some(Some("c1".into()));
        chats.push(side);
    }
    let deps = FakeDeps::with_chats(chats);
    let manager = ChatManager::new(deps.clone());
    manager.dispose();
    let session = Arc::new(FakeSession {
        spawned: true,
        ..Default::default()
    });
    let cell = Arc::new(Mutex::new(ActiveChat::new(chat, Some(session))));
    manager.shared.active_chats.insert("c1".into(), cell);
    (manager, deps)
}

fn status(deps: &FakeDeps) -> ChatStatus {
    deps.chats_get("c1").unwrap().unwrap().status
}

fn asks_to_run_a_command(manager: &ChatManager) {
    let request = ControlRequest {
        request_id: "req".into(),
        tool_name: "Bash".into(),
        tool_use_id: "tool".into(),
        input: HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    };
    manager
        .shared
        .permissions
        .lock_recover()
        .enqueue("c1", request);
}

fn sets_a_timer(manager: &ChatManager) {
    let now = mainframe_types::time::now_iso8601();
    let row = |kind: &str, block: serde_json::Value| -> ChatMessage {
        serde_json::from_value(serde_json::json!({"id": kind, "chatId": "c1", "type": kind,
            "timestamp": now, "content": [block]}))
        .unwrap()
    };
    let call = serde_json::json!({"type": "tool_use", "id": "w", "name": "ScheduleWakeup",
        "input": {"delaySeconds": 3600, "prompt": "Check the build"}});
    let answer = serde_json::json!({"type": "tool_result", "toolUseId": "w", "content": "ok",
        "isError": false});
    let rows = vec![row("assistant", call), row("tool_result", answer)];
    manager.shared.messages.lock_recover().set("c1", rows);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_finished_session_is_archived_and_keeps_its_worktree() {
    let (manager, deps) = world(started());

    let seen = manager.finished_session("c1").unwrap();
    manager.archive_finished_session("c1", &seen).await.unwrap();

    let archived = deps.chats_get("c1").unwrap().unwrap();
    assert_eq!(archived.status, ChatStatus::Archived);
    assert_eq!(archived.worktree_path.as_deref(), Some("/work/tree"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_stays_while_the_person_holds_it_or_something_is_open() {
    type Case = (&'static str, fn(&mut Chat), fn(&ChatManager));
    let cases: [Case; 12] = [
        (
            "The user started",
            |c| c.orchestration.created_by_chat_id = None,
            |_| {},
        ),
        ("pinned", |c| c.pinned = Some(true), |_| {}),
        (
            "side chat",
            |c| c.side_chat_id = Some("side".into()),
            |_| {},
        ),
        ("no session of its own", |c| c.temporary = true, |_| {}),
        (
            "no session of its own",
            |c| c.automation_run_id = Some("run".into()),
            |_| {},
        ),
        (
            "no session of its own",
            |c| c.parent_chat_id = Some(Some("lead".into())),
            |_| {},
        ),
        (
            "working",
            |c| c.process_state = Some(Some(ProcessState::Working)),
            |_| {},
        ),
        (
            "delegated work",
            |c| c.orchestration.active_child_ids = vec!["kid".into()],
            |_| {},
        ),
        (
            "a started session",
            |c| c.orchestration.awaits_report = true,
            |_| {},
        ),
        (
            "hasn’t reached",
            |c| c.orchestration.owes_result = true,
            |_| {},
        ),
        ("pending request", |_| {}, asks_to_run_a_command),
        ("timer", |_| {}, sets_a_timer),
    ];
    for (expected, describe, and) in cases {
        let mut chat = started();
        // What the archive goes by was read before the session changed.
        let seen = as_seen(&chat).unwrap();
        describe(&mut chat);
        let (manager, deps) = world(chat);
        and(&manager);

        let why = manager.finished_session("c1").unwrap_err().to_string();
        assert!(why.contains(expected), "{expected}: {why}");
        let refused = manager.archive_finished_session("c1", &seen).await;
        assert!(refused.is_err(), "{expected}: archived");
        assert_eq!(status(&deps), ChatStatus::Active, "{expected}");
    }
}

/// None of these show in the chat itself.
#[tokio::test(flavor = "multi_thread")]
async fn a_session_stays_for_what_only_others_know_of() {
    type Case = (&'static str, fn(&ChatManager, &FakeDeps));
    let cases: [Case; 4] = [
        ("The app it works on still runs", |_, deps| {
            *deps.workspace.has_launches.lock_recover() = true;
        }),
        ("It waits for the user’s answer", |manager, deps| {
            // As after a restart, before anyone opened it.
            manager.shared.active_chats.remove("c1");
            deps.set_asked_calls("c1", &["toolu_1".into()]).unwrap();
        }),
        ("one of its sub-agents", |_, deps| {
            let mut helper = test_chat("helper");
            helper.parent_chat_id = Some(Some("c1".into()));
            helper.orchestration.asked_by_chat_id = Some("c1".into());
            let mut side = test_chat("side");
            side.temporary = true;
            side.parent_chat_id = Some(Some("helper".into()));
            deps.store.insert(helper);
            deps.store.insert(side);
        }),
        ("one of its sub-agents", |_, deps| {
            let mut helper = test_chat("helper");
            helper.parent_chat_id = Some(Some("c1".into()));
            helper.orchestration.asked_by_chat_id = Some("c1".into());
            helper.process_state = Some(Some(ProcessState::Working));
            deps.store.insert(helper);
        }),
    ];
    for (expected, and) in cases {
        let (manager, deps) = world(started());
        and(&manager, &deps);
        let why = manager.finished_session("c1").unwrap_err().to_string();
        assert!(why.contains(expected), "{expected}: {why}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_app_keeps_no_session_when_another_one_shares_its_folder() {
    let (manager, deps) = world(started());
    *deps.workspace.has_launches.lock_recover() = true;
    let mut neighbour = started();
    neighbour.id = "c2".into();
    deps.store.insert(neighbour);
    assert!(manager.finished_session("c1").is_ok());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_that_changed_since_the_check_stays() {
    let (manager, deps) = world(started());
    let mut seen = manager.finished_session("c1").unwrap();
    seen.expected_updated_at = "2020-01-01T00:00:00.000Z".into();

    let refused = manager.archive_finished_session("c1", &seen).await;
    assert!(matches!(refused, Err(ArchiveError::Changed)));
    assert_eq!(status(&deps), ChatStatus::Active);
}
