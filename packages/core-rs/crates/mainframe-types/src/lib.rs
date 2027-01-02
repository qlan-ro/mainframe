//! Serde wire types shared by every daemon crate. Most modules mirror a file
//! under `packages/types/src/`, whose Zod schemas are the contract with the
//! desktop and mobile clients, plus a few dependency-free helpers (`time`,
//! `ids`, `serde_util`, `sync`, `shared_str`) that the daemon crates share.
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
pub mod asked_from;
pub mod automation;
pub mod background_task;
pub mod base64_data;
pub mod bot_face;
pub mod bot_instructions;
pub mod chat;
pub mod chat_patch;
pub mod chat_text;
pub mod claude_workflow;
pub mod cli_update;
pub mod command;
pub mod command_execution;
pub mod compaction;
pub mod computer;
pub mod content;
pub mod context;
pub mod credential;
pub mod device;
pub mod display;
pub mod encoded_size;
pub mod events;
pub mod external_mcp;
pub mod file_reference;
pub mod git;
pub mod host;
pub mod html_preview;
pub mod http_status;
pub mod ids;
pub mod launch;
pub mod lsp;
pub mod message_markers;
pub mod model_choice;
pub mod moved_state;
pub mod orchestration;
pub mod paths;
pub mod plugin;
pub mod private_fork;
pub mod project;
pub mod project_bots;
pub mod provider_setup;
pub mod recent_folder;
mod remote_specialist;
pub mod resume;
pub mod seam_error;
pub mod search;
pub mod segment;
mod segment_records;
pub mod serde_util;
pub mod session_folders;
pub mod session_move;
pub mod settings;
pub mod settings_kv;
pub mod setup_advisor;
pub mod shared_file_text;
pub mod shared_slice;
pub mod shared_str;
pub mod skill;
pub mod stopped;
pub mod suggestion;
pub mod sync;
pub mod tags;
pub mod task_key;
pub mod task_progress;
pub mod task_result;
pub mod time;
pub mod todo_normalize;
pub mod tool_call_timing;
pub mod transcript;
pub mod transcript_presentation;
pub mod turn_context;
pub mod unattended;
pub mod validation;
pub mod worktree_offer;
pub mod worktree_setup;

/// A boxed `Send` future, the return type of the daemon's async trait methods.
pub type BoxFuture<'a, T> = std::pin::Pin<Box<dyn std::future::Future<Output = T> + Send + 'a>>;
