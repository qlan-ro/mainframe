//! Integration test modules for this crate.

mod support;

#[path = "actor.rs"]
mod actor;
mod artifact_drafts;
#[path = "branch_sources.rs"]
mod branch_sources;
#[path = "chat_children.rs"]
mod chat_children;
#[path = "chat_create_round_trip.rs"]
mod chat_create_round_trip;
#[path = "chat_deletion.rs"]
mod chat_deletion;
#[path = "chat_null_row_golden.rs"]
mod chat_null_row_golden;
#[path = "chat_patch_columns.rs"]
mod chat_patch_columns;
#[path = "chat_segments.rs"]
mod chat_segments;
#[path = "chat_segments_fork.rs"]
mod chat_segments_fork;
#[path = "chat_segments_switch.rs"]
mod chat_segments_switch;
#[path = "chats.rs"]
mod chats;
mod claude_cost;
#[path = "create_atomicity.rs"]
mod create_atomicity;
mod credentials;
mod credentials_removed_bot;
#[path = "delegated_tasks.rs"]
mod delegated_tasks;
#[path = "devices.rs"]
mod devices;
#[path = "error_texts.rs"]
mod error_texts;
#[path = "html_previews.rs"]
mod html_previews;
#[path = "migrations.rs"]
mod migrations;
#[path = "orchestration.rs"]
mod orchestration;
#[path = "projects.rs"]
mod projects;
#[path = "projects_named.rs"]
mod projects_named;
mod recent_chats;
mod release_forks;
#[path = "side_chats.rs"]
mod side_chats;
mod started_sessions;
#[path = "tags.rs"]
mod tags;
mod task_links;
#[path = "turn_bookmarks.rs"]
mod turn_bookmarks;

mod codex_store;
