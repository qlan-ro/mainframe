//! Pure serde structs/enums for the wire types in `packages/types/src/*`, one `.rs` per `.ts`.
//!
//! `packages/types/src/index.ts` is a barrel re-export only; it has no Rust module
//! counterpart here — this `lib.rs` plays that role (crate root re-exports go here
//! once the submodules have real content). `__fixtures__/` and `__tests__/` are test
//! support, not wire types, and are intentionally omitted from the module list.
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

pub mod acp;
pub mod adapter;
pub mod api;
pub mod automation;
pub mod background_task;
pub mod base64_data;
pub mod chat;
pub mod chat_text;
pub mod claude_workflow;
pub mod cli_update;
pub mod command;
pub mod command_execution;
pub mod compaction;
pub mod content;
pub mod context;
pub mod device;
pub mod display;
pub mod events;
pub mod git;
pub mod host;
pub mod html_preview;
pub mod http_status;
pub mod ids;
pub mod launch;
pub mod lsp;
pub mod orchestration;
pub mod paths;
pub mod plugin;
pub mod resume;
pub mod seam_error;
pub mod search;
pub mod segment;
mod segment_records;
pub mod serde_util;
pub mod settings;
pub mod settings_kv;
pub mod setup_advisor;
pub mod shared_slice;
pub mod shared_str;
pub mod skill;
pub mod suggestion;
pub mod tags;
pub mod time;
pub mod validation;
pub type BoxFuture<'a, T> = std::pin::Pin<Box<dyn std::future::Future<Output = T> + Send + 'a>>;
pub mod task_progress;
pub mod task_result;
pub mod transcript;
pub mod worktree_offer;

pub mod tool_call_timing;

pub mod transcript_presentation;

pub mod sync;

pub mod chat_patch;

pub mod todo_normalize;

pub mod external_mcp;
pub mod message_markers;
