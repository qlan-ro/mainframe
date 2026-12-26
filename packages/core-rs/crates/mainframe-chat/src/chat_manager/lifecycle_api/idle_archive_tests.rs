//! An idle archive ends a session and its side chat only while nothing runs, waits, is delegated or is queued in either.
use super::super::super::idle_test_session::IdleTestSession;
use super::*;
use crate::test_support::{FAIL_QUEUE_READ, FakeDeps, test_chat};
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_types::adapter::ControlRequest;

struct World {
    manager: ChatManager,
    deps: Arc<FakeDeps>,
    sessions: HashMap<&'static str, Arc<IdleTestSession>>,
    seen: IdleArchiveRequest,
}

const PARENT: &str = "parent";
const SIDE: &str = "side";

fn world() -> World {
    let mut parent = test_chat(PARENT);
    parent.status = ChatStatus::Active;
    parent.side_chat_id = Some(SIDE.into());
    let mut side = test_chat(SIDE);
    side.status = ChatStatus::Active;
    side.temporary = true;
    side.parent_chat_id = Some(Some(PARENT.into()));
    let chats = [parent, side];
    let seen = IdleArchiveRequest {
        expected_updated_at: chats[0].updated_at.clone(),
        side_chat: Some(SideChatSeen {
            id: SIDE.into(),
            updated_at: chats[1].updated_at.clone(),
        }),
        keep_worktree: None,
    };
    let deps = FakeDeps::with_chats(chats.to_vec());
    let db = mainframe_db::actor::SqliteActor::spawn(|| {
        let db = mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"))?;
        db.connection().execute_batch(
            "INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p1','p','/p','','');
             INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at)
             VALUES ('parent','p1','claude','active','',''), ('side','p1','claude','active','','')",
        )?;
        Ok(db)
    });
    assert!(deps.store.idle_db.set(db.unwrap()).is_ok());
    let manager = ChatManager::new(deps.clone());
    manager.dispose();
    let sessions = chats.map(|chat| {
        let session = Arc::new(IdleTestSession::new());
        let id = if chat.id == SIDE { SIDE } else { PARENT };
        let cell = Arc::new(Mutex::new(ActiveChat::new(chat, Some(session.clone()))));
        manager.shared.active_chats.insert(id.into(), cell);
        (id, session)
    });
    World {
        manager,
        deps,
        sessions: sessions.into(),
        seen,
    }
}

impl World {
    fn provider(&self, id: &str, state: InputQuiescence) {
        *self.sessions[id].quiescence.lock_recover() = state;
    }

    async fn refusal(&self) -> String {
        let refused = self.manager.archive_idle_chat(PARENT, &self.seen).await;
        let status = |id| self.deps.chats_get(id).unwrap().map(|chat| chat.status);
        assert_eq!(status(PARENT), Some(ChatStatus::Active));
        assert_eq!(status(SIDE), Some(ChatStatus::Active));
        assert!(self.sessions.values().all(|session| session.is_spawned()));
        refused
            .expect_err("the archive ended open work")
            .to_string()
    }
}

/// A child of the idle parent works, so the daemon queues the message and answers before the archive arrives.
#[tokio::test(flavor = "multi_thread")]
async fn an_idle_archive_keeps_a_prompt_whose_send_already_returned() {
    for receiver in [PARENT, SIDE] {
        let world = world();
        world.provider(receiver, InputQuiescence::Busy);
        let sent = world
            .manager
            .send_message_with_queue_id(receiver, "do not lose me", None, None);
        assert!(sent.await.unwrap().is_some(), "{receiver}: not queued");
        world.provider(receiver, InputQuiescence::Quiet);

        let why = world.refusal().await;
        assert!(why.contains("queued messages"), "{receiver}: {why}");
        let queue = world.deps.idle_queue_list(receiver).unwrap();
        assert_eq!(queue[0].content, "do not lose me", "{receiver}");
    }
}

type Make = fn(&World, &str);

fn active(world: &World, id: &str) -> Arc<Mutex<ActiveChat>> {
    world.manager.shared.active(id).unwrap()
}

fn asks_to_run_a_command(world: &World, id: &str) {
    let request = ControlRequest {
        request_id: "req".into(),
        tool_name: "Bash".into(),
        tool_use_id: "tool".into(),
        input: HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    };
    let mut permissions = world.manager.shared.permissions.lock_recover();
    permissions.enqueue(id, request);
}

fn suggests_a_move(world: &World, id: &str) {
    let id = id.to_owned();
    let db = world.deps.store.idle_db.get().unwrap();
    db.call_blocking(move |db| {
        let request =
            "INSERT INTO session_move_requests(id,chat_id,reason,created_at) VALUES ('m',?1,'','')";
        db.connection().execute(request, [id])?;
        Ok(())
    })
    .unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn an_idle_archive_refuses_whatever_either_chat_still_has_open() {
    let cases: [(&str, Make); 7] = [
        ("background tasks", |world, id| {
            world.provider(id, InputQuiescence::Busy);
        }),
        ("delegated work", |world, id| {
            let cell = active(world, id);
            let tasks = &mut cell.lock_recover().chat.orchestration;
            tasks.active_child_ids = vec!["child".into()];
        }),
        ("undelivered results", |world, id| {
            let cell = active(world, id);
            cell.lock_recover().chat.orchestration.owed_result = true;
        }),
        ("working", |world, id| {
            active(world, id).lock_recover().turn_started_at = Some(1);
        }),
        ("working", |world, id| {
            let cell = active(world, id);
            cell.lock_recover().chat.process_state = Some(Some(ProcessState::Working));
        }),
        ("pending request", asks_to_run_a_command),
        ("a decision for you", suggests_a_move),
    ];
    for (expected, open) in cases {
        for (id, whose) in [(PARENT, "The session"), (SIDE, "The side chat")] {
            let world = world();
            open(&world, id);
            let why = world.refusal().await;
            assert!(why.contains(expected), "{id}: {why}");
            assert!(why.starts_with(whose), "{id}: {why}");
        }
    }
}

#[tokio::test]
async fn an_idle_archive_refuses_when_a_queue_cannot_be_read() {
    let world = world();
    FAIL_QUEUE_READ.set(true);
    let why = world.refusal().await;
    FAIL_QUEUE_READ.set(false);
    assert!(why.contains("couldn’t check"), "{why}");

    let archived = world.manager.archive_idle_chat(PARENT, &world.seen).await;
    archived.unwrap();
    assert!(world.deps.chats_get(SIDE).unwrap().is_none());
}
