use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use dashmap::DashMap;
use mainframe_adapter_api::{
    AdapterError, AdapterSession, BoxFuture, ForkPinError, ForkPinRequest, ImageInput,
    PlanModeActionHandler,
};
use mainframe_services::commands::{find_mainframe_command, wrap_mainframe_command};
use mainframe_services::workspace::is_worktree_present;
use mainframe_services::workspace::worktree::is_directory_present;
use mainframe_types::adapter::{
    ControlResponse, DetectedPr, ExternalSessionPage, ForkSource, ProviderQuota, SessionOptions,
};
use mainframe_types::background_task::{
    BackgroundTask, derive_background_activity, to_activity_task,
};
use mainframe_types::chat::{
    Chat, ChatMessage, ChatMessageType, ChatStatus, DisplayStatus, MessageContent, NewChat,
    ProcessState, QueuedMessageRef, TodoItem,
};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::content::LeafContent;
use mainframe_types::context::{SessionContext, SessionMention, SkillFileEntry};
use mainframe_types::display::ChatHistoryPayload;
use mainframe_types::display::{DisplayMessage, ToolCategories};
use mainframe_types::events::DaemonEvent;
use mainframe_types::settings::ExecutionMode;
use mainframe_types::time::now_iso8601;
use tracing::info;

use delivery::{Delivery, NewMessage, TurnSource, Typed};

use crate::config_manager::{ChatConfigManager, ConfigError};
use crate::degraded_recovery::DegradedRecoveryError;
use crate::event_handler::{EventHandler, PushOut};
use crate::external_session_service::{ExternalSessionDeps, ExternalSessionService};
use crate::fork::{PendingForkState, fork_title};
use crate::history_cache::HistorySnapshotCache;
use crate::lifecycle_manager::{ChatLifecycleManager, LifecycleError};
use crate::message_cache::MessageCache;
use crate::permission_handler::{ChatPermissionHandler, PermissionError};
use crate::permission_manager::PermissionManager;
use crate::plan_mode_actions::{ChatPlanModeCtx, PlanHost};
use crate::plan_mode_handler::PlanModeHandler;
use crate::title_generator::derive_title_from_message;
use crate::types::ActiveChat;
use crate::worktree_offer::{OfferError, WorktreeOfferRegistry};
use mainframe_types::message_markers::visible_message_text;
use mainframe_types::worktree_offer::WorktreeSwitchOffer;

mod adapter_window;
mod capabilities;
#[cfg(test)]
mod codex_idle_mapping_tests;
mod config_api;
pub(crate) mod construct;
mod conversation_texts;
mod delete;
mod delivery;
mod deps;
mod discard;
mod enrich;
mod errors;
mod external_facade;
mod fork_api;
mod fork_sweep;
mod gate_owner;
mod gate_schedule;
mod handoff_resolve;
mod handoff_send;
mod history;
mod history_refresh;
mod idle_maintenance;
mod input_receipts;
mod search;
mod search_files;
pub use input_receipts::{InputReceipt, SteerHandoff};
mod initial_history;
mod kept_files;
pub use kept_files::KeepError;
mod lifecycle_api;
#[cfg(test)]
mod maintenance_delivery_tests;
mod maintenance_queue;
mod maintenance_queue_admission;
mod maintenance_queue_close;
mod maintenance_queue_edit;
mod maintenance_queue_grant;
mod maintenance_queue_hold;
mod maintenance_queue_park;
mod maintenance_queue_pause;
mod maintenance_queue_pause_end;
mod maintenance_queue_payload;
mod maintenance_queue_quiescence;
mod maintenance_queue_recovery;
mod maintenance_queue_stop;
pub use maintenance_queue_stop::PendingStop;
mod end_session;
mod maintenance_queue_write;
mod move_requests;
pub(crate) mod notifications;
mod open_work;
pub(crate) use open_work::is_agents_own;
mod outside_turns;
mod plan_host;
mod prompt_submit;
pub use prompt_submit::{PromptAdmission, PromptRoute, PromptSubmission};
mod queued_context;
mod queued_message_actions;
mod queued_message_status;
mod read_state;
mod reads;
mod restart;
mod resume_history;
mod retire_fork;
mod small_model;
mod task_links;
mod task_result_retry;
pub use resume_history::HistoryRetry;
pub use small_model::AskedBy;
mod read_only;
mod release_forks;
mod send;
mod send_entry;
mod send_outgoing;
mod send_queue;
pub(crate) mod shared;
mod side_chat;
mod source_move;
mod state;
mod steer;
mod stopped;
mod switch_api;
mod switch_fork;
mod tag_sync;
mod tool_image;
mod transcript_refresh;
mod unarchive;
mod unattended;
mod update;
mod worktree_setup;
mod worktree_users;

pub use capabilities::{
    AdapterPort, AskedCalls, ChatStore, EventEmitter, ProjectPaths, Pusher, QueueGrant,
    QueueGrantPort, ReadOnly, WorkspacePort,
};
pub use deps::ChatManagerDeps;
pub use errors::{
    ArchiveError, CommandMeta, DeleteError, DiscardError, ForkError, Invocation,
    RemoveProjectError, RenameError, SendError, TrustWorkspaceError,
};
pub use external_facade::ExternalSessionFacade;
pub use history::ResumeSnapshot;
pub use history_refresh::RefreshedHistory;
pub use idle_maintenance::validate_idle_compaction_config;
pub use queued_message_actions::QueuedCancel;
pub use queued_message_status::QueuedMessageStatus;
pub(crate) use shared::remap_history as remap_history_for;
pub(crate) use shared::{build_history_session, compose_if_multi, composed_chat, is_working};
pub use side_chat::OpenSideChatError;
pub use unarchive::UnarchiveNativeSessionError;
pub use update::ProcessedAttachments;

// `ForkChatError` (the fork-a-chat action, `fork_api.rs`) is distinct from
// `ForkError` above (the `fork_to_worktree` action).
pub use crate::fork::{AdapterForkInfo, ForkChatError, ForkCreateInput, ForkPoint};

pub(crate) use state::{ChatShared, PendingChatUpdate};
// `enrich_chat`/`is_working` have no direct caller left in this file — every
// caller (enrich.rs, construct.rs) reaches them through this re-import via its
// own `use super::*`, so removing this line would break the glob for them.
use shared::{apply_tuning_impl, enrich_chat, holds_turn_queue, now_ms, remap_history};
pub use side_chat::is_side_chat;
pub use source_move::MoveGuard;
pub use stopped::ContinueWithError;
pub(crate) use stopped::pause_of;

pub type Registry = Arc<DashMap<String, Arc<Mutex<ActiveChat>>>>;
/// Insertion-ordered (FIFO): `queue_state` snapshots render in the order we
/// iterate, so enqueue order IS the wire contract. Queues are tiny (a few
/// prompts), so linear scans by uuid beat carrying an ordered-map dependency.
type QueuedRefs = Arc<Mutex<Vec<QueuedMessageRef>>>;

// ── ChatManager facade ───────────────────────────────────────────────────────

pub struct ChatManager {
    shared: Arc<ChatShared>,
    event_handler: Arc<EventHandler>,
    lifecycle: Arc<ChatLifecycleManager>,
    permission_handler: ChatPermissionHandler,
    config: ChatConfigManager,
    idle_scanner: Mutex<crate::idle_scanner::IdleSessionScanner>,
    compaction_scanner: Mutex<Option<tokio::task::JoinHandle<()>>>,
    limit_sweep: Mutex<Option<tokio::task::JoinHandle<()>>>,
    external_sessions: Option<Arc<dyn ExternalSessionFacade>>,
    worktree_offers: Arc<WorktreeOfferRegistry>,
    worktree_setups: crate::worktree_setup::WorktreeSetups,
    self_ref: Arc<std::sync::OnceLock<std::sync::Weak<ChatManager>>>,
    /// One lock per chat, held across `prepare_handoff`'s check-then-insert
    /// (`handoff_send.rs`), so two sends racing for the same chat cannot
    /// both build and record a handoff.
    handoff_locks: mainframe_runtime::sync::KeyedMutex,
    texts: conversation_texts::ConversationTexts,
    teardown: Arc<crate::chat_teardown::ChatTeardown>,
}

#[cfg(test)]
#[path = "chat_manager_tests.rs"]
pub(crate) mod tests;

#[cfg(test)]
mod idle_compaction_tests;

#[cfg(test)]
#[path = "chat_manager/abandoned_compaction_tests.rs"]
mod abandoned_compaction_tests;
#[cfg(test)]
mod idle_test_session;

#[cfg(test)]
mod idle_compaction_events;
#[cfg(test)]
mod idle_compaction_rejections;
#[cfg(test)]
mod idle_compaction_turn_race_tests;
#[cfg(test)]
mod idle_stop_tests;
#[cfg(test)]
mod plan_answer_tests;
#[cfg(test)]
mod session_lock_tests;
