//! `mainframe-adapter-codex` — the Codex CLI integration (app-server JSON-RPC).
//!
//! This crate owns the Codex JSON-RPC framing, `turn/start` config, approval
//! handling, and rollout-reader history formats. The daemon boot registers
//! `CodexAdapter` directly.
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

mod adapter;
mod agent_message_partial;
pub mod approval_handler;
mod chatgpt_subscription;
mod child_work;
mod codex_error_info;
mod collab_activity;
mod collab_card;
mod collab_identity;
mod collab_protocol;
mod collab_resolve;
mod command_metadata;
mod command_state;
mod compaction;
mod configured_cli;
mod context_files;
mod context_window;
mod effective_model;
mod error_notification;
pub mod event_mapper;
mod external_session_details;
mod external_session_parse;
pub mod external_sessions;
mod fork;
mod fork_pin;
mod generated_image;
pub mod history;
mod history_collab;
mod history_collab_resolve;
mod history_complete;
mod history_convert;
mod history_load;
mod history_page;
pub mod home;
#[cfg(test)]
mod home_protocol;
mod image_generation_history;
mod image_generation_render;
mod item_outcome;
pub mod item_types;
pub mod jsonrpc;
mod mcp_result;
mod only_these_tools;
mod orchestration_args;
mod parent_id_sink;
mod plan_mode_handler;
mod question_log;
mod question_record;
mod quota_identity;
mod quota_pull;
mod quota_rate_limit;
mod read_tool_result_from_rollout;
mod recent_folders;
mod rollout_apply_patch;
mod rollout_fork;
pub mod rollout_reader;
mod rollout_reconstruct;
mod rollout_stream;
mod rollout_turns;
mod rollout_unified_exec;
mod session;
mod session_state;
mod skills;
mod spawn_brief;
mod thread_item_render;
mod thread_item_variants;
pub mod thread_registry;
mod thread_request;
mod title_generator;
mod transcript;
mod turn_config;
mod turn_error;
mod turn_lifecycle;
mod turn_model;
mod turn_plan;
mod turn_times;
pub mod types;
mod unarchive;
mod user_input;
mod web_search_action;
mod web_search_history;
mod web_search_render;

pub use adapter::CodexAdapter;
pub use session::{CodexScanDeps, CodexSession};

mod notification_types;
mod presentation_fields;
mod presentation_history;
#[cfg(test)]
mod presentation_history_tests;
mod presentation_sink;
mod thread_read_types;
mod transcript_presentation;

mod skills_provider;

mod quota_source;

mod external_sessions_provider;
