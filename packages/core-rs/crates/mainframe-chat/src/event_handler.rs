use mainframe_types::sync::LockExt as _;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

use mainframe_adapter_api::SessionSink;
use mainframe_adapter_api::pr_detection::PrDetectionSink;
use mainframe_types::adapter::{
    ContextUsage, ControlRequest, DetectedPr, MessageMetadata, ProviderQuota, SessionResult,
};
use mainframe_types::chat::{
    ChatMessage, ChatMessageType, MessageContent, MessageContentNode, ProcessState,
    QueuedMessageRef, TodoItem,
};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::content::LeafContent;
use mainframe_types::context::SkillFileEntry;
use mainframe_types::display::{DisplayMessage, StreamingLeafKind};
use mainframe_types::events::{
    ChatNotificationKind, ChatNotificationLevel, ChatUpdatedReason, DaemonEvent,
};
use mainframe_types::time::now_iso8601;
use tracing::{debug, warn};

use crate::attention_request::{AttentionDedupe, normalize_attention_body};
use crate::chat_manager::ChatShared;
use crate::chat_surface::{self, ChatSurface, ChatSurfaceEvent, CompactionPhase, TurnStopReason};
use crate::message_cache::MessageCache;
use crate::permission_manager::{CancelOutcome, PermissionManager};
use crate::types::ActiveChat;
use crate::worktree_offer::WorktreeOfferRegistry;
use partial_overlay::PartialOverlays;
use worktree_tool::{creates_worktree, moves_transcript};

pub(crate) mod display_projection;
mod failure_text;
pub(crate) use failure_text::failure_reason;
mod outcome;
mod partial_overlay;
mod resume_snapshot;
mod worktree_tool;

const PUSH_BODY_MAX_LENGTH: usize = 200;
#[cfg(any(test, feature = "test-support"))]
pub(crate) fn compute_session_file_path(cwd: &str, session_id: &str) -> String {
    let encoded = mainframe_types::paths::encode_claude_project_path(cwd);
    let safe_session = mainframe_types::paths::encode_claude_project_path(session_id);
    let home = dirs::home_dir().unwrap_or_default();
    home.join(".claude")
        .join("projects")
        .join(encoded)
        .join(format!("{safe_session}.jsonl"))
        .to_string_lossy()
        .into_owned()
}

/// Truncate to [`PUSH_BODY_MAX_LENGTH`] chars, ending in an ellipsis; shared
/// with `attention_request::normalize_attention_body`.
pub(crate) fn truncate_push_body(text: &str) -> String {
    mainframe_types::chat_text::truncate_with_ellipsis(text, PUSH_BODY_MAX_LENGTH)
}

pub struct EventHandler {
    shared: Arc<ChatShared>,
    messages: Arc<Mutex<MessageCache>>,
    permissions: Arc<Mutex<PermissionManager>>,
    partial_overlays: PartialOverlays,
    /// A confirmed worktree-creating tool result triggers its rescan.
    worktree_offers: Arc<WorktreeOfferRegistry>,
    /// Survives a session resume because it is kept on the handler,
    /// not the per-session sink `build_sink` recreates.
    attention_dedupe: Arc<Mutex<AttentionDedupe>>,
    /// Display updates, and the chat-surface observer they go to, attached
    /// after construction via [`EventHandler::set_chat_surface`] — mirrors
    /// `ChatManager::attach_self`'s `OnceLock` pattern so a handler built with
    /// no surface attached (most tests) is a silent no-op, not a construction
    /// error.
    display: Arc<DisplayFeed>,
}

impl EventHandler {
    pub(crate) fn new(
        shared: Arc<ChatShared>,
        worktree_offers: Arc<WorktreeOfferRegistry>,
    ) -> Self {
        let partial_overlays = PartialOverlays::new();
        Self {
            messages: shared.messages.clone(),
            permissions: shared.permissions.clone(),
            display: Arc::new(DisplayFeed {
                shared: shared.clone(),
                overlays: partial_overlays.clone(),
                surface: OnceLock::new(),
                lanes: Default::default(),
            }),
            shared,
            partial_overlays,
            worktree_offers,
            attention_dedupe: Arc::new(Mutex::new(AttentionDedupe::default())),
        }
    }

    /// Attach the chat-surface observer. Idempotent-once: a second call is a
    /// no-op (the `OnceLock` already holds the first surface), matching
    /// `attach_self`'s convention elsewhere in this crate.
    pub fn set_chat_surface(&self, surface: Arc<dyn ChatSurface>) {
        /* expected */
        let _ = self.display.surface.set(surface); // First attachment wins.
    }

    /// Notify the attached surface (a no-op when none is attached). Public so
    /// `ChatManager`'s send path (turn accepted/started, outside the sink)
    /// can drive the same observer the sink drives.
    pub(crate) fn notify_chat_surface(&self, event: ChatSurfaceEvent) {
        match &event {
            ChatSurfaceEvent::ChatEnded { chat_id } => {
                self.shared.history_cache.forget_served(chat_id);
                self.messages.lock_recover().close_prompts(chat_id);
            }
            ChatSurfaceEvent::Resync { chat_id }
            | ChatSurfaceEvent::TranscriptCleared { chat_id } => {
                self.shared.history_cache.forget_served(chat_id)
            }
            _ => {}
        }
        self.display.notify(event);
    }

    /// Build the session sink for `chat_id`. The sink never answers permissions
    /// itself, so it takes no responder; chat_manager retains that callback
    /// separately.
    pub fn build_sink(
        &self,
        chat_id: &str,
        built_for_session_id: Option<String>,
    ) -> Arc<dyn SessionSink> {
        Arc::new(PrDetectionSink::new(Arc::new(
            self.session_sink(chat_id, built_for_session_id),
        )))
    }

    fn session_sink(&self, chat_id: &str, built_for_session_id: Option<String>) -> SessionSinkImpl {
        SessionSinkImpl {
            chat_id: chat_id.to_string(),
            built_for_session_id,
            force_stopping: AtomicBool::new(false),
            live_compaction: Mutex::new(None),
            pending_claude_init: Mutex::new(None),
            completion_text: Mutex::new(None),
            messages: self.messages.clone(),
            permissions: self.permissions.clone(),
            partial_overlays: self.partial_overlays.clone(),
            shared: self.shared.clone(),
            worktree_offers: self.worktree_offers.clone(),
            pending_file_paths: Mutex::new(HashMap::new()),
            pending_subagent_ids: Mutex::new(HashSet::new()),
            pending_worktree_triggers: Mutex::new(HashSet::new()),
            pending_transcript_moves: Mutex::new(HashSet::new()),
            attention_dedupe: self.attention_dedupe.clone(),
            display: self.display.clone(),
        }
    }

    /// Emit a display revision for a chat (code paths outside the session sink).
    pub(crate) fn emit_display(&self, chat_id: &str) {
        self.display.emit(chat_id);
    }

    /// Send the chat's held display update, if any (call before its history
    /// is dropped).
    pub(crate) fn flush_display(&self, chat_id: &str) {
        self.display.flush(chat_id);
    }

    /// Remove the chat's partial-overlay entries, every session's, and any
    /// held update (call on chat end/archive) — nothing else clears this
    /// per-chat bookkeeping.
    pub fn clear_display_state(&self, chat_id: &str) {
        self.display.forget(chat_id);
    }

    /// The chat's current in-flight overlay message, for `ChatManager`'s resume
    /// snapshot — the same read `DisplayFeed` uses for live revisions, so
    /// a snapshot taken mid-stream can project it through the identical step.
    pub fn current_overlay_message(&self, chat_id: &str) -> Option<ChatMessage> {
        self.partial_overlays.message_for(chat_id)
    }
}

struct SessionSinkImpl {
    force_stopping: AtomicBool,
    live_compaction: Mutex<Option<sink_compaction::LiveCompaction>>,
    pending_claude_init: Mutex<Option<mainframe_db::chats::PendingClaudeInit>>,
    completion_text: Mutex<Option<String>>,
    chat_id: String,
    built_for_session_id: Option<String>,
    messages: Arc<Mutex<MessageCache>>,
    permissions: Arc<Mutex<PermissionManager>>,
    partial_overlays: PartialOverlays,
    shared: Arc<ChatShared>,
    worktree_offers: Arc<WorktreeOfferRegistry>,
    pending_file_paths: Mutex<HashMap<String, String>>,
    pending_subagent_ids: Mutex<HashSet<String>>,
    pending_worktree_triggers: Mutex<HashSet<String>>,
    pending_transcript_moves: Mutex<HashSet<String>>,
    attention_dedupe: Arc<Mutex<AttentionDedupe>>,
    display: Arc<DisplayFeed>,
}

use mainframe_types::time::now_ms;

#[cfg(test)]
mod attention_tests;

#[cfg(test)]
mod chat_surface_tests;
#[cfg(test)]
mod display_emission_tests;

#[cfg(test)]
mod partial_overlay_tests;

#[cfg(test)]
mod worktree_trigger_tests;

#[cfg(test)]
mod permission_cancel_tests;

#[cfg(test)]
mod pr_detection_wiring_tests;

#[cfg(test)]
mod stable_id_characterization_tests;

#[cfg(test)]
#[path = "event_handler_tests_support.rs"]
mod tests;

mod tool_timing;
#[cfg(test)]
mod tool_timing_tests;

mod push;
mod read_only_chat;
pub use push::PushOut;
mod display_emission;
mod display_pace;
use display_emission::DisplayFeed;
mod sink;
mod sink_compaction;
mod sink_exit;
mod sink_limit;
mod sink_messages;
mod sink_metadata;
pub(crate) use sink_limit::Limits;
mod sink_notifications;
mod sink_permissions;
mod sink_queue;
mod sink_result;
mod sink_segments;
mod sink_tools;

mod presentation;
#[cfg(test)]
mod presentation_tests;

mod sink_result_notifications;

mod idle_maintenance;
