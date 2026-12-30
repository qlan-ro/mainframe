//! `mainframe-chat` — the `ChatManager` state machine and session orchestration.
//!
//! Active chats live in a shared `DashMap` registry of per-chat
//! `Arc<Mutex<ActiveChat>>` cells (`Registry`); the permission queue
//! stays FIFO per chat, and a chat lock is never held across an `.await` that
//! emits events or does session I/O.
#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(
        clippy::too_many_lines,
        clippy::unwrap_used,
        clippy::expect_used,
        reason = "Test assertions and scenarios"
    )
)]

macro_rules! storage_event {
    ($shared:expr, $result:expr $(, $fallback:expr)?) => {
        storage_event!($shared, None; $result $(, $fallback)?)
    };
    ($shared:expr, $chat_id:expr; $result:expr $(, $fallback:expr)?) => {
        match $result {
            Ok(value) => value,
            Err(error) => {
                $shared.report_storage_error($chat_id, &error);
                return $($fallback)?;
            }
        }
    };
}

pub mod attachment_processor;
pub mod chat_cwd;
pub mod chat_manager;
pub mod chat_surface;
pub mod chat_viewers;
pub mod config_manager;
pub mod config_transcripts;
pub mod context_tracker;
pub mod credential_waits;
pub mod degraded_recovery;
pub mod event_handler;
pub mod external_session_service;
pub mod fork;
pub mod handoff;
pub mod lifecycle_manager;
pub mod message_cache;
pub mod no_persistence;
pub mod orchestration_hooks;
pub mod permission_handler;
pub mod resolve_tuning;
pub mod resolve_tuning_for_chat;
pub mod scheduled_work;
pub mod segments;
pub mod types;
pub mod worktree_offer;
pub mod worktree_setup;

mod attention_request;
mod chat_store;
mod chat_teardown;
mod composed_history;
mod config_respawn_guard;
mod fork_cut;
mod history_cache;
mod history_restore;
mod history_validation;
mod idle_compaction;
mod idle_compaction_history;
mod idle_offload;
mod idle_release;
mod idle_scanner;
mod permission_manager;
mod plan_mode_actions;
mod plan_mode_handler;
mod title_generator;
mod tool_call_timing;
mod transcript_presence;
mod typed_history;
mod window_marker;
mod worktree_offer_scan;
mod worktree_sharing;

pub use history_validation::HistoryValidation;
pub use permission_manager::is_restored;
pub use typed_history::typed_history;
pub use worktree_sharing::WorktreeUser;

#[cfg(any(test, feature = "test-support"))]
#[expect(dead_code, reason = "Shared test helpers")]
pub mod test_support;
#[cfg(any(test, feature = "test-support"))]
mod test_support_chat;
