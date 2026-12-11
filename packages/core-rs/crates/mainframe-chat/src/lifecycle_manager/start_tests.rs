//! What a start settles before it spawns: the directory, the persistence and the resume target.
use std::sync::Arc;

use mainframe_types::adapter::ForkSource;
use mainframe_types::chat::ChatStatus;
use mainframe_types::events::DaemonEvent;

use super::tests::{FakeDeps, chat_over, fake, manager};
use crate::fork::PendingForkState;
use crate::test_support::FakeSession;

async fn start(deps: &Arc<FakeDeps>) {
    deps.set_session_to_return(Arc::new(FakeSession {
        spawn_ok: true,
        ..FakeSession::default()
    }));
    manager(deps.clone()).start_chat("c1").await;
}

#[tokio::test]
async fn a_chat_starts_in_its_own_directory_or_names_the_one_that_is_gone() {
    let scratch = "/data/scratch/c1";
    for (case, worktree, scratch, present, started, error) in [
        ("project", None, None, "/proj", Some("/proj"), None),
        (
            "project gone",
            None,
            None,
            "/other",
            None,
            Some("Project directory does not exist or is not accessible: /proj"),
        ),
        (
            "worktree gone",
            Some("/wt/x"),
            None,
            "/proj",
            None,
            Some("Worktree directory does not exist: /wt/x"),
        ),
        (
            "worktree, project gone",
            Some("/wt/x"),
            None,
            "/wt/x",
            Some("/wt/x"),
            None,
        ),
        (
            "no project, scratch not created yet",
            None,
            Some(scratch),
            "/proj",
            Some(scratch),
            None,
        ),
    ] {
        let mut chat = chat_over("c1", worktree, ChatStatus::Active);
        chat.scratch_path = scratch.map(str::to_string);
        chat.no_project = scratch.is_some();
        let deps = fake(chat, Vec::new());
        deps.paths.set_present_paths(&[present]);

        start(&deps).await;

        let sessions = deps.adapters.created_sessions.lock().unwrap();
        let cwds: Vec<_> = sessions.iter().map(|s| s.project_path.as_str()).collect();
        assert_eq!(cwds, Vec::from_iter(started), "{case}");
        let ensured = deps.paths.ensure_dir_calls.lock().unwrap().clone();
        assert_eq!(ensured, Vec::from_iter(scratch), "{case}");
        let events = deps.events();
        let errors: Vec<_> = events
            .iter()
            .filter_map(|event| match event {
                DaemonEvent::Error { chat_id, error } => Some((chat_id.as_deref(), error.as_str())),
                _ => None,
            })
            .collect();
        assert_eq!(
            errors,
            Vec::from_iter(error.map(|e| (Some("c1"), e))),
            "{case}"
        );
        let processes = events
            .iter()
            .filter(|event| matches!(event, DaemonEvent::ProcessStarted { .. }));
        assert_eq!(processes.count(), usize::from(started.is_some()), "{case}");
    }
}

#[tokio::test]
async fn only_a_temporary_chat_drops_persistence_and_a_dead_session_is_never_resumed() {
    for (case, temporary, capable, stored, ephemeral, resumed) in [
        (
            "temporary, its session dead",
            true,
            true,
            Some("s1"),
            true,
            None,
        ),
        (
            "temporary, no capability",
            true,
            false,
            Some("s1"),
            false,
            Some("s1"),
        ),
        ("durable, nothing stored", false, true, None, true, None),
    ] {
        let mut chat = chat_over("c1", None, ChatStatus::Active);
        chat.temporary = temporary;
        chat.vendor_session_id = stored.map(str::to_string);
        chat.vendor_session_ephemeral = ephemeral;
        let deps = fake(chat, Vec::new());
        *deps.adapters.no_persistence_capability.lock().unwrap() = capable;

        start(&deps).await;

        let updates = deps.store.updates.lock().unwrap();
        let flags: Vec<_> = updates
            .iter()
            .filter_map(|(_, patch)| patch.vendor_session_ephemeral)
            .collect();
        assert_eq!(flags, [temporary && capable], "{case}");
        let lost = deps.store.mark_context_lost_calls.lock().unwrap();
        let lost: Vec<_> = lost.iter().map(|(id, _)| id.as_str()).collect();
        let dead = ephemeral && stored.is_some();
        assert_eq!(lost, Vec::from_iter(dead.then_some("c1")), "{case}");
        let sessions = deps.adapters.created_sessions.lock().unwrap();
        assert!(!sessions.is_empty(), "{case}");
        assert!(
            sessions.iter().all(|s| s.chat_id.as_deref() == resumed),
            "{case}: {sessions:?}"
        );
    }
}

#[tokio::test]
async fn an_unsent_fork_loads_and_starts_from_its_pending_source() {
    let source = ForkSource {
        source_session_id: "parent-session".to_string(),
        resume_path: Some("/tmp/fork-snapshots/n1/parent-session.jsonl".to_string()),
        last_turn_id: None,
    };
    for (forked, created) in [(true, 1), (false, 0)] {
        let deps = fake(chat_over("c1", None, ChatStatus::Active), Vec::new());
        if forked {
            let pending = PendingForkState {
                fork_source: source.clone(),
                snapshot_dir: "/tmp/fork-snapshots/n1".to_string(),
                provisional_title: "Untitled (fork)".to_string(),
            };
            deps.set_pending_fork("c1", pending);
        }
        deps.set_session_to_return(FakeSession::with_activity(false, None));
        let mgr = manager(deps.clone());
        mgr.load_chat("c1").await;
        let loaded = deps.adapters.created_sessions.lock().unwrap().len();
        assert_eq!(loaded, created, "a load, forked: {forked}");

        mgr.start_chat("c1").await;
        let sessions = deps.adapters.created_sessions.lock().unwrap();
        assert_eq!(sessions.len(), created + 1, "a start, forked: {forked}");
        for session in sessions.iter() {
            assert_eq!(session.chat_id, None);
            assert_eq!(session.fork_source, forked.then(|| source.clone()));
        }
    }
}
