use super::*;
use crate::chat_manager::idle_compaction_tests::fixture;
use crate::chat_manager::idle_test_session::IdleTestSession;
use crate::chat_manager::maintenance_queue::wait_tests::finish_turn;
use crate::chat_manager::maintenance_queue_quiescence::tests::{
    sent, settle_tasks, wait_until_sent,
};
use mainframe_types::sync::LockExt as _;
use std::sync::atomic::{AtomicBool, Ordering};

struct FakeGrant {
    answer: Mutex<QueueGrant>,
    /// Runs while the worker is asked, before its answer comes back.
    asked: Mutex<Option<Box<dyn FnOnce() + Send>>>,
}

impl QueueGrantPort for FakeGrant {
    fn check(&self) -> BoxFuture<'_, QueueGrant> {
        if let Some(asked) = self.asked.lock_recover().take() {
            asked();
        }
        let answer = *self.answer.lock_recover();
        Box::pin(async move { answer })
    }
}

fn mock_cli() -> IdleTestSession {
    let mut session = IdleTestSession::new();
    session.inner.adapter = Some("mock-cli".into());
    session
}

struct Workspace {
    manager: Arc<ChatManager>,
    session: Arc<IdleTestSession>,
    grant: Option<Arc<FakeGrant>>,
    interrupted: Arc<AtomicBool>,
}

impl Workspace {
    async fn start(grant: Option<QueueGrant>) -> Self {
        let (manager, _deps, session) = fixture(mock_cli()).await;
        assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
        let grant = grant.map(|answer| {
            Arc::new(FakeGrant {
                answer: Mutex::new(answer),
                asked: Mutex::default(),
            })
        });
        if let Some(grant) = &grant {
            let port: Arc<dyn QueueGrantPort> = grant.clone();
            assert!(manager.shared.queue_grant.port.set(port).is_ok());
        }
        let interrupted = Arc::new(AtomicBool::new(false));
        let flag = interrupted.clone();
        *session.during_interrupt.lock_recover() =
            Some(Box::pin(async move { flag.store(true, Ordering::SeqCst) }));
        manager
            .send_message("c", "first", None, None)
            .await
            .unwrap();
        Self {
            manager,
            session,
            grant,
            interrupted,
        }
    }

    fn answer(&self, answer: QueueGrant) {
        *self.grant.as_ref().unwrap().answer.lock_recover() = answer;
    }

    async fn queue(&self, text: &str) -> Result<Option<String>, SendError> {
        let queued = self
            .manager
            .send_message_with_queue_id("c", text, None, None)
            .await;
        settle_tasks().await;
        queued
    }

    fn queued(&self) -> Vec<String> {
        self.manager
            .get_queued_for_chat("c")
            .into_iter()
            .map(|r| r.content)
            .collect()
    }

    fn stored(&self) -> Vec<Option<u64>> {
        let rows = self.manager.shared.deps.idle_queue_list("c").unwrap();
        rows.into_iter().map(|input| input.grant_epoch).collect()
    }

    fn shows(&self, text: &str) -> bool {
        self.manager
            .shared
            .messages
            .lock_recover()
            .get("c")
            .is_some_and(|messages| {
                messages.iter().any(|m| {
                    serde_json::to_string(&m.content).is_ok_and(|json| json.contains(text))
                })
            })
    }

    async fn end_turn(&self) {
        finish_turn(&self.session, false);
        settle_tasks().await;
    }
}

const ACTIVE: QueueGrant = QueueGrant::Active { epoch: 0 };

#[tokio::test]
async fn w4_a_revoked_grant_cancels_the_queued_prompt_and_lets_the_run_finish() {
    for (name, after) in [
        ("revoked", QueueGrant::Ended),
        ("revoked and granted again", QueueGrant::Active { epoch: 1 }),
    ] {
        let w = Workspace::start(Some(ACTIVE)).await;
        assert!(w.queue("queued").await.unwrap().is_some(), "{name}: held");
        assert_eq!(w.stored(), [Some(0)], "{name}");
        assert!(w.shows("queued"), "{name}");
        w.answer(after);
        w.manager.shared.schedule_maintenance_drain("c");
        settle_tasks().await;
        assert!(
            w.manager.held_queue_turn_running("c"),
            "{name}: run continues"
        );

        w.end_turn().await;
        assert_eq!(sent(&w.session), ["first"], "{name}: never starts");
        assert!(w.queued().is_empty() && w.stored().is_empty(), "{name}");
        assert!(!w.shows("queued"), "{name}: leaves the transcript");
        assert!(!w.interrupted.load(Ordering::SeqCst), "{name}");
    }
}

#[tokio::test]
async fn the_grant_it_was_queued_under_releases_the_prompt() {
    let w = Workspace::start(Some(ACTIVE)).await;
    w.queue("queued").await.unwrap().expect("held");
    w.end_turn().await;
    wait_until_sent(&w.session, 2).await;
    assert_eq!(sent(&w.session), ["first", "queued"]);
}

#[tokio::test]
async fn a_grant_that_answers_during_a_restart_hold_starts_nothing_until_it_ends() {
    let w = Workspace::start(Some(ACTIVE)).await;
    w.queue("queued").await.unwrap().expect("held");
    let manager = Arc::downgrade(&w.manager);
    let hold = move || {
        let limit = std::time::Duration::from_secs(30);
        manager.upgrade().unwrap().hold_work(limit);
    };
    *w.grant.as_ref().unwrap().asked.lock_recover() = Some(Box::new(hold));
    w.end_turn().await;

    assert!(w.grant.as_ref().unwrap().asked.lock_recover().is_none());
    assert_eq!(sent(&w.session), ["first"]);
    assert_eq!(w.stored(), [Some(0)], "still queued, not claimed");
    for lock in ["drain", "maintenance", "queue-control"] {
        let lock = w.manager.handoff_locks.get(&format!("{lock}:c"));
        assert!(lock.try_lock_owned().is_ok());
    }
    assert!(w.manager.lifecycle.chats_in_flight().is_empty());

    w.manager.release_work();
    wait_until_sent(&w.session, 2).await;
    assert_eq!(sent(&w.session), ["first", "queued"]);
}

#[tokio::test(start_paused = true)]
async fn cloud_briefly_unavailable_holds_the_prompt_until_it_answers() {
    let w = Workspace::start(Some(ACTIVE)).await;
    w.queue("queued").await.unwrap().expect("held");
    w.answer(QueueGrant::Unavailable);
    w.end_turn().await;
    tokio::time::advance(std::time::Duration::from_secs(6)).await;
    settle_tasks().await;
    assert_eq!(sent(&w.session), ["first"]);
    assert_eq!(w.queued(), ["queued"]);

    w.answer(ACTIVE);
    tokio::time::advance(std::time::Duration::from_secs(6)).await;
    settle_tasks().await;
    wait_until_sent(&w.session, 2).await;
    assert_eq!(sent(&w.session), ["first", "queued"]);
}

#[tokio::test]
async fn without_a_confirmed_grant_nothing_is_queued() {
    for answer in [QueueGrant::Ended, QueueGrant::Unavailable] {
        let w = Workspace::start(Some(answer)).await;
        let refused = w.queue("queued").await;
        assert!(
            matches!(refused, Err(SendError::QueueAccessUnconfirmed)),
            "{answer:?}: {refused:?}"
        );
        assert!(w.queued().is_empty() && w.stored().is_empty(), "{answer:?}");
        assert!(!w.shows("queued"), "{answer:?}");
    }
}

#[tokio::test]
async fn a_row_without_a_grant_epoch_is_cancelled() {
    let w = Workspace::start(Some(ACTIVE)).await;
    w.end_turn().await;
    w.manager
        .enqueue_maintenance_input("c", "from before", None, None)
        .await
        .unwrap();
    w.manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(sent(&w.session), ["first"]);
    assert!(w.queued().is_empty() && w.stored().is_empty());
}

#[tokio::test]
async fn off_a_project_workspace_mock_cli_keeps_its_own_queue() {
    let w = Workspace::start(None).await;
    assert_eq!(w.queue("next").await.unwrap(), None);
    assert_eq!(sent(&w.session), ["first", "next"]);
    assert!(w.stored().is_empty());
}
