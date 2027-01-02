//! A send or task result that reaches a chat while its archive is stopping
//! sessions is refused at once, and the archive still finishes.
use super::*;
use crate::chat_manager::SendError;
use mainframe_adapter_api::AdapterError;
use mainframe_types::git::{IdleArchiveRequest, SideChatSeen};
use mainframe_types::orchestration::QueuedTaskResult;

/// The parent is idle; its side chat's session stops only when `gate` opens.
struct Stopping {
    mgr: Arc<ChatManager>,
    deps: Arc<FakeDeps>,
    gate: Arc<tokio::sync::Semaphore>,
    archive: tokio::task::JoinHandle<Result<Option<WorktreeRemoval>, ArchiveError>>,
    restarted: Arc<FakeSession>,
}

async fn archive_while_the_side_chat_stops(wt: &str) -> Stopping {
    let (parent, side) = with_side_chat(wt);
    let deps = FakeDeps::with_chats(vec![parent, side.clone()]);
    let queue = mainframe_db::actor::SqliteActor::spawn(|| {
        let db = mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"))?;
        db.connection().execute_batch(
            "INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p1','p','/p','','');
             INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at) VALUES ('solo','p1','claude','active','','')",
        )?;
        Ok(db)
    })
    .unwrap();
    assert!(deps.store.idle_db.set(queue).is_ok());
    let mgr = Arc::new(ChatManager::new(deps.clone()));
    let gate = Arc::new(tokio::sync::Semaphore::new(0));
    let stopping = Arc::new(FakeSession {
        spawned: true,
        kill_gate: Some(gate.clone()),
        ..Default::default()
    });
    seed_active(&mgr, "side", side, stopping.clone());
    let restarted = Arc::new(FakeSession {
        spawn_ok: true,
        ..Default::default()
    });
    deps.set_session_to_return(restarted.clone());
    let archiver = mgr.clone();
    let archive = tokio::spawn(async move { archiver.try_archive_chat("solo", true).await });
    while stopping.kills() == 0 {
        tokio::task::yield_now().await;
    }
    Stopping {
        mgr,
        deps,
        gate,
        archive,
        restarted,
    }
}

async fn arrive(mgr: &ChatManager, input: &str) -> Result<(), SendError> {
    let result = [QueuedTaskResult {
        task_id: "task".into(),
        child_chat_id: "child".into(),
    }];
    match input {
        "send" => mgr.send_message("solo", "hello", None, None).await,
        "send behind a queued message" => {
            mgr.enqueue_maintenance_input("solo", "earlier", None, None)
                .await?;
            mgr.send_message("solo", "hello", None, None).await
        }
        "task result" => {
            mgr.enqueue_task_result("solo", "done", "Review", &result)
                .await
        }
        other => unreachable!("{other}"),
    }
}

/// The message is in before the archive holds the chats, and its turn has not started yet.
#[tokio::test]
async fn an_idle_archive_leaves_a_session_or_side_chat_that_just_got_a_message() {
    for receiver in ["solo", "side"] {
        let (_dir, wt) = fake_worktree();
        let (parent, side) = with_side_chat(&wt);
        let seen = IdleArchiveRequest {
            expected_updated_at: parent.updated_at.clone(),
            side_chat: Some(SideChatSeen {
                id: side.id.clone(),
                updated_at: side.updated_at.clone(),
            }),
            keep_worktree: Some(wt.clone()),
        };
        let deps = FakeDeps::with_chats(vec![parent, side]);
        let mgr = ChatManager::new(deps.clone());

        let message = mgr.lifecycle.begin_send(receiver).await;
        let refused = mgr.archive_idle_chat("solo", &seen).await;
        assert!(matches!(refused, Err(ArchiveError::Changed)), "{receiver}");
        assert_eq!(status(&deps, "solo"), ChatStatus::Active, "{receiver}");
        assert!(deps.chats_get("side").unwrap().is_some(), "{receiver}");

        drop(message);
        mgr.archive_idle_chat("solo", &seen).await.unwrap();
        assert_eq!(status(&deps, "solo"), ChatStatus::Archived, "{receiver}");
        assert!(std::path::Path::new(&wt).exists(), "{receiver}");
    }
}

/// Before the fix the input held the chat's queue lock while it waited for
/// the archive, and the archive waited for that lock: both hung. A send behind
/// a queued message was queued and reported sent, then the archive dropped it.
#[tokio::test(flavor = "multi_thread")]
async fn an_input_during_an_archive_is_refused_and_the_archive_finishes() {
    for input in ["send", "send behind a queued message", "task result"] {
        let (_dir, wt) = fake_worktree();
        let run = archive_while_the_side_chat_stops(&wt).await;

        let refused = tokio::time::timeout(Duration::from_secs(1), arrive(&run.mgr, input))
            .await
            .unwrap_or_else(|_| panic!("the {input} waited for the archive"));
        match refused {
            Err(SendError::Adapter(AdapterError::DeliveryRejected(message))) => {
                assert!(message.contains("being archived"), "{input}: {message}");
            }
            other => panic!("the {input} was not refused: {other:?}"),
        }
        assert!(
            run.deps
                .idle_queue_list("solo")
                .unwrap()
                .iter()
                .all(|queued| queued.content == "earlier"),
            "the {input} was queued for an archived chat"
        );

        run.gate.add_permits(1);
        let removal = tokio::time::timeout(Duration::from_secs(1), run.archive)
            .await
            .unwrap_or_else(|_| panic!("the archive hung after the {input}"))
            .unwrap()
            .unwrap();
        assert_eq!(removal, Some(WorktreeRemoval::Removed), "{input}");
        assert_eq!(status(&run.deps, "solo"), ChatStatus::Archived, "{input}");
        assert!(!run.restarted.is_spawned(), "{input} started a session");
    }
}

#[tokio::test]
async fn a_send_after_archive_is_refused_until_the_bot_replacement_commits() {
    let (_dir, wt) = fake_worktree();
    let (parent, side) = with_side_chat(&wt);
    let deps = FakeDeps::with_chats(vec![parent, side]);
    let mgr = ChatManager::new(deps.clone());
    let _closing = mgr.archive_for_replacement("solo").await.unwrap();
    assert_eq!(status(&deps, "solo"), ChatStatus::Archived);
    let error = arrive(&mgr, "send").await.unwrap_err();
    assert!(error.never_delivered());
    assert!(error.to_string().contains("being archived"), "{error}");
}
