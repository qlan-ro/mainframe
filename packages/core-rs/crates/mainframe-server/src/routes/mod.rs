//! HTTP route modules, one per API surface.
//!
//! Each route module exposes `pub fn router() -> Router<Arc<AppCtx>>` (`health`
//! exposes its bare handler instead). `http.rs` mounts them (see the mount table
//! there).

pub mod adapter_catalog;
mod adapter_model;
pub mod adapters;
pub mod agent_outbox;
pub mod artifact_drafts;
pub mod artifact_preview;
pub(crate) mod assistant_automations;
pub mod attachments;
pub mod auth;
pub mod automation_admin;
pub mod automation_credentials_github;
pub mod automation_webhook;
pub mod automations;
#[cfg(test)]
pub(crate) mod automations_test_support;
pub mod background_tasks;
pub(crate) mod branch_sources;
pub mod bundle_previews;
pub mod catch_up;
#[cfg(test)]
mod chat_actions_tests;
pub mod chat_commands;
pub mod chat_continue;
pub mod chat_create;
pub mod chat_discard;
pub mod chat_fork;
#[cfg(test)]
mod chat_lifecycle_tests;
pub mod chat_native_session;
pub mod chat_read;
pub mod chat_recovery;
pub mod chat_side_chat;
pub mod chat_switch;
#[cfg(test)]
mod chat_switch_tests;
pub mod chat_unattended;
pub mod chat_workflow_runs;
pub mod chats;
pub mod cleanup;
pub mod cli_update;
pub mod commands;
pub mod computer;
pub mod context;
pub mod credentials;
pub mod delegated_tasks;
pub mod device;
pub mod env_keys;
#[cfg(test)]
pub(crate) mod expo_test_support;
pub mod external_sessions;
pub mod files;
pub mod git;
pub mod git_chat;
pub mod git_remotes;
pub(crate) mod git_scope;
pub mod git_write;
pub mod health;
pub mod html_previews;
pub(crate) mod kept_file;
pub mod launch;
pub mod lsp_routes;
pub mod mcp;
pub mod notifications;
pub(crate) mod older_stores;
mod preview_guard;
pub(crate) mod private_forks;
mod project_bot_chats;
pub mod project_bot_edits;
pub(crate) mod project_bot_skills;
pub mod project_bots;
mod project_cloud_link;
pub(crate) mod project_folders;
mod project_place;
pub mod projects;
mod projects_named;
pub mod provider_setup;
pub(crate) mod quit;
pub mod quota;
pub(crate) mod recent_folders;
#[cfg(test)]
mod refusals_tests;
pub(crate) mod restart;
#[cfg(test)]
pub(crate) mod route_test_support;
pub mod search;
pub mod session_changes;
pub(crate) mod session_moves;
pub mod session_transcripts;
pub mod settings;
pub mod setup_advisor;
pub mod skills_cli;
pub mod skills_registry;
pub mod suggestions;
pub mod tags;
pub mod task_sessions;
pub mod tool_images;
pub mod tunnel;
pub mod tunnel_ports;
pub mod voice;
pub mod workspace_html;
pub mod worktree;
pub mod worktree_offer;

pub(crate) mod body;

pub(crate) mod turn_bookmarks;

#[cfg(test)]
mod cleanup_tests;
