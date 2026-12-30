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
mod agent_description;
pub mod artifact_client;
mod artifact_publish;
pub mod assistant_event;
mod cli_capabilities;
mod cliproxy;
mod compaction_start;
mod computer_results;
mod constants;
mod context_breakdown;
mod context_files;
mod control_probe;
mod effective_model;
pub mod events;
mod external_session_cache;
mod external_session_enrich;
mod external_session_paths;
mod external_sessions;
pub mod fork;
mod fork_cut;
pub mod frontmatter;
pub mod history;
pub mod history_converters;
mod history_source_index;
mod history_subagents;
mod history_tool_result;
mod live_agent_facts;
pub mod messages;
pub mod models;
mod orchestration_args;
mod partial_stream;
mod permission_updates;
pub mod plan_mode_handler;
pub mod probe_models;
mod prompt_snapshot;
mod question_answers;
mod quiescence;
mod quota_parse;
mod quota_pull;
mod quota_rate_limit;
mod quota_usage;
mod recent_folders;
pub mod session;
mod session_control;
mod skill_path;
pub mod skills;
mod slash_builtins;
mod slash_catalog;
pub mod task_events;
mod task_placement;
pub mod title_generator;
#[cfg(test)]
mod title_generator_tests;
pub(crate) mod tool_denial;
pub mod transcript;
mod transcript_presentation;
pub mod trust_store;
mod tuning;
mod user_event;
pub(crate) mod user_payload;
pub mod workflow_events;

#[cfg(test)]
mod presentation_history;
#[cfg(test)]
mod presentation_tests;

mod skills_provider;

mod config_conflicts;
pub mod retention;

mod quota_source;

pub mod layout;

mod external_sessions_provider;

mod cache_classification;
