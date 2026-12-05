//! `mainframe-adapter-claude` — the Claude CLI integration (stream-json).
//!
//! Covers the Claude CLI integration plus the Claude-specific slice of the
//! message pipeline. This crate owns the stream-json event shapes, spawn args,
//! stdin `control_request` envelopes, SIGTERM→SIGKILL + 10s SIGINT interrupt
//! semantics, and JSONL history formats; unknown inbound event types are logged
//! at debug on every occurrence and skipped — never a hard error.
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

pub mod adapter;
pub mod agent_description;
pub mod artifact_client;
mod artifact_publish;
pub mod assistant_event;
pub mod cliproxy;
pub mod constants;
mod context_breakdown;
pub mod context_files;
mod effective_model;
pub mod events;
pub mod external_session_cache;
pub mod external_session_enrich;
pub mod external_session_paths;
pub mod external_sessions;
pub mod fork;
mod fork_cut;
pub mod frontmatter;
pub mod history;
pub mod history_converters;
mod history_source_index;
pub mod history_subagents;
pub mod history_tool_result;
mod live_agent_facts;
pub mod messages;
pub mod models;
mod orchestration_args;
pub mod partial_stream;
pub mod permission_updates;
pub mod plan_mode_handler;
pub mod probe_models;
mod question_answers;
mod quiescence;
pub mod quota_parse;
pub mod quota_pull;
pub mod quota_rate_limit;
pub mod session;
pub mod session_control;
pub mod skill_path;
pub mod skills;
pub mod task_events;
pub mod title_generator;
#[cfg(test)]
mod title_generator_tests;
pub(crate) mod tool_denial;
pub mod transcript;
mod transcript_presentation;
pub mod trust_store;
pub mod tuning;
pub mod user_event;
pub(crate) mod user_payload;
pub mod workflow_events;

#[cfg(test)]
mod presentation_history;
#[cfg(test)]
mod presentation_tests;

mod skills_provider;

mod config_conflicts;

mod quota_source;

pub mod layout;

mod external_sessions_provider;

mod cache_classification;
