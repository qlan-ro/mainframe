use super::*;
use crate::test_support::FakeSession;
use mainframe_types::settings_kv::SettingsKv as _;

pub(super) use crate::test_support::FakeDeps;

pub(super) fn chat_over(id: &str, worktree: Option<&str>, status: ChatStatus) -> Chat {
    crate::test_support::ChatBuilder::new(id)
        .worktree(worktree)
        .status(status)
        .build()
}

/// The shared fake with `chat` and its `siblings` stored in a project at
/// `/proj` whose launch scope can be stopped.
pub(super) fn fake(chat: Chat, siblings: Vec<Chat>) -> Arc<FakeDeps> {
    let mut chats = vec![chat];
    chats.extend(siblings);
    let deps = FakeDeps::with_chats(chats);
    deps.set_project_path("/proj");
    *deps.workspace.has_launches.lock().unwrap() = true;
    deps
}

/// A lifecycle manager over `deps`, with the event handler and offer
/// registry it needs built over the same shared state.
pub(super) fn manager(deps: Arc<FakeDeps>) -> ChatLifecycleManager {
    let shared = ChatShared::new(deps);
    let offers = Arc::new(WorktreeOfferRegistry::new(shared.clone()));
    let handler = Arc::new(EventHandler::new(shared.clone(), offers.clone()));
    ChatLifecycleManager::new(shared, handler, offers)
}

#[tokio::test]
async fn archiving_kills_the_chats_work_and_the_last_chat_of_a_scope_releases_it() {
    use ChatStatus::{Active, Archived};
    let (x, y) = (Some("/wt/x"), Some("/wt/y"));
    for (case, worktree, delete, sibling, launches, released) in [
        ("another worktree", x, true, (y, Active), true, x),
        ("an archived sibling", x, false, (x, Archived), true, x),
        ("a shared worktree", x, false, (x, Active), true, None),
        ("a launchless scope", x, false, (y, Active), false, x),
        (
            "the project root",
            None,
            false,
            (x, Active),
            true,
            Some("/proj"),
        ),
        (
            "a shared project root",
            None,
            false,
            (None, Active),
            true,
            None,
        ),
    ] {
        let chat = chat_over("c1", worktree, Active);
        let deps = fake(chat.clone(), vec![chat_over("c2", sibling.0, sibling.1)]);
        // The tunnels have their own stop, so a scope that never launched still closes them.
        *deps.workspace.has_launches.lock().unwrap() = launches;
        let mgr = manager(deps.clone());
        let session = FakeSession::with_activity(true, None);
        let cell = ActiveChat::new(chat, Some(session.clone()));
        let cells = &mgr.shared.active_chats;
        cells.insert("c1".to_string(), Arc::new(Mutex::new(cell)));

        let stopped = mgr.stop_for_archive("c1").await.unwrap();
        mgr.finish_archive_chat("c1", delete, stopped).await;

        assert_eq!(session.kills(), 1, "{case}");
        let killed = if delete {
            &["kill:c1:no-wt", "kill:c1:/wt/x"][..]
        } else {
            &["kill:c1:no-wt"][..]
        };
        assert_eq!(*deps.workspace.order.lock().unwrap(), killed, "{case}");
        let scope = released.map(|path| ("p1".to_string(), path.to_string()));
        let scope = Vec::from_iter(scope);
        let tunnels = deps.workspace.tunnel_stop_calls.lock().unwrap();
        assert_eq!(*tunnels, scope, "{case}: tunnels");
        let stopped = deps.workspace.stop_calls.lock().unwrap();
        let expected = if launches { scope.as_slice() } else { &[] };
        assert_eq!(*stopped, expected, "{case}: launches");
        let events: Vec<_> = deps
            .events()
            .into_iter()
            .filter_map(|event| match event {
                DaemonEvent::LaunchScopeReleased {
                    project_id,
                    effective_path,
                } => Some((project_id, effective_path)),
                _ => None,
            })
            .collect();
        assert_eq!(events, scope, "{case}: event");
    }
}

#[tokio::test]
async fn fork_to_worktree_keeps_accept_edits_permission_mode() {
    let mut source = chat_over("source", None, ChatStatus::Active);
    source.permission_mode = Some(ExecutionMode::AcceptEdits);
    let deps = fake(source, Vec::new());

    manager(deps.clone())
        .fork_to_worktree("source", "main", "feature")
        .await
        .unwrap();

    let created = deps.store.created.lock().unwrap();
    assert_eq!(created[0].permission_mode.as_deref(), Some("acceptEdits"));
}

#[tokio::test]
async fn default_model_for_uses_only_explicit_provider_settings() {
    let deps = fake(chat_over("c1", None, ChatStatus::Active), Vec::new());
    let mgr = manager(deps.clone());
    assert_eq!(mgr.default_model_for("codex").await, None);
    for (saved, expected) in [
        ("custom-model", Some("custom-model")),
        ("default", None),
        ("", None),
    ] {
        deps.settings
            .set("provider", "codex.defaultModel", saved)
            .await
            .unwrap();
        assert_eq!(mgr.default_model_for("codex").await.as_deref(), expected);
    }
}

#[tokio::test]
async fn stale_unattended_settings_are_safe_on_creation_and_when_reopening_a_failed_chat() {
    let mut chat = chat_over("old", None, ChatStatus::Active);
    chat.adapter_id = "agy".into();
    chat.permission_mode = Some(ExecutionMode::Yolo);
    let deps = fake(chat, vec![]);
    deps.set_adapter_info(
        serde_json::from_value(serde_json::json!({
            "id": "agy", "name": "Google Antigravity", "description": "", "installed": true,
            "models": [], "capabilities": {"planMode": true, "autoMode": true, "noUnattended": true}
        }))
        .unwrap(),
    );
    deps.settings
        .set("provider", "agy.defaultMode", "yolo")
        .await
        .unwrap();
    let mgr = manager(deps.clone());
    let new = NewChat {
        project_id: "p1".into(),
        adapter_id: "agy".into(),
        ..Default::default()
    };
    mgr.create_chat_with_defaults(new, None, None)
        .await
        .unwrap();
    assert_eq!(
        deps.store.created.lock().unwrap()[0]
            .permission_mode
            .as_deref(),
        Some("default")
    );

    mgr.load_chat("old").await;
    let loaded = mgr.chat_or_db("old").unwrap();
    let spawn = mgr.session_spawn_options("old", &loaded, false).await;
    assert_eq!(spawn.permission_mode, Some(ExecutionMode::Default));
}
