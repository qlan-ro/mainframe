//! The axum HTTP app, the WebSocket layer, the response envelope, and path
//! validation.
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
pub mod acp_ws;
pub mod async_err;
pub mod automations_deps;
mod bounded_read;
pub mod chat_deps;
pub mod chat_seams;
#[cfg(test)]
pub(crate) mod chat_test_support;
mod chat_tuning;
mod chat_viewers;
mod chat_writing;
mod cli_defaults;
pub mod cli_update;
mod codex_home;
pub mod cors_origin;
mod credential_http;
pub mod credentials;
pub mod ctx;
pub mod db;
mod default_adapter;
pub mod external_mcp;
mod fs_utils;
#[cfg(test)]
mod git_test_support;
pub mod http;
pub(crate) mod input_error;
mod local_app;
pub mod middleware;
pub mod net;
pub mod orchestration_deps;
mod own_files;
pub mod path_utils;
mod picture_type;
pub mod provider_setup;
pub mod respond;
pub mod ripgrep;
pub mod routes;
pub mod session_edits;
mod session_kill_bridge;
pub mod setup_advisor;
pub mod shared_bot;
pub mod skills_cli;
pub mod suggestions;
pub mod voice;
pub mod websocket;
pub mod worker_queue_grant;
pub mod worker_role;
pub mod ws_file_watch;
pub mod ws_schemas;

pub use acp_ws::{FacadeHub, spawn_background_bridge};
pub use automations_deps::build_automations_engine;
pub use chat_deps::{ChatManagerParams, build_chat_manager};
pub use chat_seams::{
    LaunchStopper, NoopScopeTunnelStopper, RegistryLaunchStopper, RegistryScopeTunnelStopper,
    ScopeTunnelStopper,
};
pub use ctx::{AppCtx, GitFactory, Services};
pub use db::Db;
pub use http::{BODY_LIMIT_BYTES, build_app, build_app_with};
pub use orchestration_deps::build_orchestration;
pub use websocket::{WsClients, spawn_broadcast_pump};

pub mod wiring;

pub mod bootstrap;

mod lsp_websocket;

#[cfg(any(test, feature = "test-support"))]
pub mod test_support;

#[cfg(test)]
mod worktree_base_tests;

mod worktree_membership;
