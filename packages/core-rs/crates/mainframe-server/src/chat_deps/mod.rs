//! Production chat capabilities and their daemon collaborators.

use mainframe_chat::chat_manager::{
    AdapterPort, ChatStore, EventEmitter, ProjectPaths, Pusher, WorkspacePort,
};

use mainframe_chat::segments::categories::union_categories;
use std::sync::Arc;

use mainframe_adapter_api::pr_detection::scan_history_for_prs;
use mainframe_adapter_api::{
    AdapterError, AdapterRegistry, AdapterSession, BoxFuture, ForkPinError, ForkPinRequest,
    PlanModeActionHandler,
};
use mainframe_background_tasks::kill::{KillTasksForChatArgs, SessionLike, kill_tasks_for_chat};
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_chat::attachment_processor;
use mainframe_chat::chat_manager::{
    AdapterForkInfo, ChatManager, ChatManagerDeps, ProcessedAttachments,
};
use mainframe_chat::context_tracker::{
    AttachmentLister, ContextDb, extract_mentions_from_text, get_session_context,
};
use mainframe_chat::event_handler::PushOut;
use mainframe_chat::external_session_service::ExternalSessionDeps;
use mainframe_chat::resolve_tuning_for_chat::resolve_tuning_for_chat;
use mainframe_claude_workflows::store::ClaudeWorkflowStore;
use mainframe_services::attachment::AttachmentStore;
use mainframe_services::attachment::attachment_store::AttachmentKind;
use mainframe_services::notifications::should_notify_permission;
use mainframe_services::push::push_service::{PushMessage, PushPriority};
use mainframe_services::push::{PushService, StillWaiting};
use mainframe_services::quota::QuotaManager;
use mainframe_types::adapter::{ExternalSessionPage, ProviderQuota, SessionOptions};
use mainframe_types::background_task::BackgroundTask;
use mainframe_types::chat::{
    Chat, ChatMessage, ChatMessageType, MessageContent, NewChat, ResolvedTuning,
};
use mainframe_types::content::LeafContent;
use mainframe_types::context::{SessionAttachment, SessionAttachmentKind};
use mainframe_types::display::{DisplayMessage, ToolCategories};
use mainframe_types::events::DaemonEvent;
use mainframe_types::seam_error::SeamError;
use mainframe_types::settings_kv::SettingsKv;
use tokio::sync::broadcast;

use crate::chat_seams::{LaunchStopper, ScopeTunnelStopper};
use crate::ctx::GitFactory;
use crate::db::Db;

/// The daemon-side `ChatManagerDeps`. Cheap to clone-share (every field is an
/// `Arc`/handle), constructed once at boot in [`build_chat_manager`].
pub struct DaemonChatDeps {
    db: Db,
    notification_config: std::sync::RwLock<Arc<mainframe_types::settings::NotificationConfig>>,
    adapters: Arc<AdapterRegistry>,
    background_tasks: Arc<BackgroundTaskTracker>,
    attachments: Arc<AttachmentStore>,
    push: Arc<PushService>,
    git: GitFactory,
    broadcast: broadcast::Sender<DaemonEvent>,
    launch: Arc<dyn LaunchStopper>,
    scope_tunnels: Arc<dyn ScopeTunnelStopper>,
    quota: Arc<QuotaManager>,
    /// Shared with `AppCtx` and the `ClaudeAdapter` — the daemon's single
    /// per-chat workflow-run store (the CLI-exit sweep's target).
    claude_workflows: Arc<ClaudeWorkflowStore>,
    /// The daemon's data directory (`AppCtx::data_dir`). A non-project chat's
    /// scratch cwd is `<data_dir>/scratch/<chatId>`, `fork_snapshots_dir`
    /// joins `"fork-snapshots"` onto it, and `history_cache_dir` joins
    /// `"cache/history"` onto it (the history snapshot cache's cold-load
    /// shortcut). Threaded in rather than read via
    /// `mainframe_runtime::config::get_data_dir()` at request time: that
    /// helper does synchronous I/O, which a request-path deps method must
    /// not do.
    data_dir: std::path::PathBuf,
    /// The Codex home new chats share sign-in and config with.
    codex_owner_home: Option<std::path::PathBuf>,
}

impl ChatManagerDeps for DaemonChatDeps {
    fn settings(&self) -> &dyn SettingsKv {
        &self.db
    }
}

mod adapters;
mod asked_calls;
mod bridges;
mod build;
mod codex_home;
mod external_sessions;
mod imported_history;
mod scan;
#[path = "../chat_deps_segments.rs"]
mod segments;
mod small_model;
mod store;
mod store_queue;
mod tuning;
mod workspace;
use bridges::AttachmentListerHandle;
#[cfg(any(test, feature = "test-support"))]
pub(crate) use build::build_with_codex_owner;
pub use build::{ChatManagerParams, build_chat_manager};
#[cfg(test)]
use scan::scan_history_for_mentions;
#[cfg(test)]
#[path = "../chat_deps_tests.rs"]
mod tests;
