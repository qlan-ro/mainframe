//! The chat listing enriches every row from store answers shared across the
//! listing (project paths, chats with queued idle input). Each listed chat must
//! still serialize exactly as the per-chat read, which asks the store itself.

use std::path::Path;
use std::sync::Arc;

use mainframe_adapter_api::AdapterRegistry;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_chat::chat_manager::ChatManager;
use mainframe_claude_workflows::store::ClaudeWorkflowStore;
use mainframe_db::DatabaseManager;
use mainframe_db::idle_compaction_queue::{self, DeliveryState, QueuedInput};
use mainframe_server::chat_seams::{NoopLaunchStopper, NoopScopeTunnelStopper};
use mainframe_server::{Db, GitFactory, build_chat_manager};
use mainframe_services::attachment::AttachmentStore;
use mainframe_services::push::PushService;
use mainframe_services::quota::{QuotaManager, QuotaManagerDeps};
use mainframe_types::chat::{Chat, ChatMessage, ChatMessageType, ChatStatus, NewChat};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::events::DaemonEvent;
use mainframe_types::settings_kv::MemorySettings;
use tokio::sync::broadcast;

fn manager(db: Db, data_dir: &Path) -> Arc<ChatManager> {
    let (broadcast, _) = broadcast::channel::<DaemonEvent>(16);
    build_chat_manager(mainframe_server::ChatManagerParams {
        db,
        adapters: Arc::new(AdapterRegistry::new()),
        background_tasks: Arc::new(BackgroundTaskTracker::new()),
        attachments: Arc::new(AttachmentStore::new(data_dir.join("attachments"))),
        push: Arc::new(PushService::new()),
        git: GitFactory,
        broadcast,
        launch: Arc::new(NoopLaunchStopper),
        scope_tunnels: Arc::new(NoopScopeTunnelStopper),
        quota: Arc::new(QuotaManager::new(QuotaManagerDeps {
            settings: Arc::new(MemorySettings::default()),
            emit_event: Box::new(|_| {}),
            now: None,
        })),
        claude_workflows: Arc::new(ClaudeWorkflowStore::new()),
        chat_surface: None,
        data_dir: data_dir.to_path_buf(),
    })
}

fn project(db: &Db, path: &Path) -> String {
    let path = path.to_string_lossy().into_owned();
    db.call_blocking(move |d| d.projects.create(&path, None))
        .unwrap()
        .id
}

fn chat(db: &Db, project_id: &str, archived: bool) -> String {
    let project_id = project_id.to_owned();
    db.call_blocking(move |d| {
        let chat = d.chats.create(&NewChat {
            project_id,
            adapter_id: "claude".to_string(),
            ..Default::default()
        })?;
        if archived {
            let patch = ChatPatch {
                status: Some(ChatStatus::Archived),
                ..Default::default()
            };
            d.chats.update(&chat.id, &patch)?;
        }
        Ok(chat.id)
    })
    .unwrap()
}

fn queue(db: &Db, chat_id: &str, uuid: &str, task_result_title: Option<&str>) {
    let metadata = task_result_title.map(|title| {
        std::collections::HashMap::from([("taskResultTitle".to_owned(), serde_json::json!(title))])
    });
    let input = QueuedInput {
        delivery: DeliveryState::Pending,
        uuid: uuid.into(),
        content: "text".into(),
        prepared_text: "text".into(),
        text_prefix: String::new(),
        images: Vec::new(),
        attachment_ids: None,
        command: None,
        skill: None,
        message: ChatMessage {
            id: uuid.into(),
            chat_id: chat_id.into(),
            r#type: ChatMessageType::User,
            content: Vec::new(),
            timestamp: "2026-12-09T00:00:00Z".into(),
            metadata,
        },
        attempt: None,
        task_results: Vec::new(),
        parked: false,
        grant_epoch: None,
        private_context: false,
        steered: false,
    };
    let chat_id = chat_id.to_owned();
    db.call_blocking(move |d| idle_compaction_queue::put(d.connection(), &chat_id, &input))
        .unwrap();
}

fn outbox_len(chat: &Chat) -> usize {
    chat.orchestration.agent_outbox.as_ref().map_or(0, Vec::len)
}

#[tokio::test]
async fn listing_matches_per_chat_reads_across_projects() {
    let data_dir = tempfile::tempdir().unwrap();
    let (root_a, root_b) = (data_dir.path().join("a"), data_dir.path().join("b"));
    std::fs::create_dir_all(&root_a).unwrap();
    std::fs::create_dir_all(&root_b).unwrap();
    let db = Db::spawn(|| DatabaseManager::open(Path::new(":memory:"))).unwrap();
    let (a, b) = (project(&db, &root_a), project(&db, &root_b));
    let gone = project(&db, &data_dir.path().join("deleted"));

    let queued = chat(&db, &a, false);
    queue(&db, &queued, "q-1", Some("Task finished"));
    queue(&db, &queued, "q-2", None);
    let plain = chat(&db, &a, false);
    let archived_queued = chat(&db, &b, true);
    queue(&db, &archived_queued, "q-3", Some("Archived task finished"));
    let archived = chat(&db, &b, true);
    let missing_dir = chat(&db, &gone, false);

    let manager = manager(db, data_dir.path());
    let listed = manager
        .list_filtered(None, None, false, true, true)
        .unwrap();

    assert_eq!(listed.len(), 5);
    for chat in &listed {
        let single = manager.try_get_chat(&chat.id).unwrap().unwrap();
        assert_eq!(
            serde_json::to_value(chat).unwrap(),
            serde_json::to_value(&single).unwrap(),
            "listed chat {} differs from its per-chat read",
            chat.id
        );
    }
    let by_id = |id: &str| listed.iter().find(|c| c.id == id).unwrap();
    assert_eq!(outbox_len(by_id(&queued)), 1);
    assert_eq!(outbox_len(by_id(&archived_queued)), 1);
    assert_eq!(outbox_len(by_id(&plain)), 0);
    assert_eq!(outbox_len(by_id(&archived)), 0);
    assert_eq!(by_id(&plain).directory_missing, Some(false));
    assert_eq!(by_id(&missing_dir).directory_missing, Some(true));
}
