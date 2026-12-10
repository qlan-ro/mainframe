//! Integration test modules for this crate.

#[path = "actor.rs"]
mod actor;
#[path = "chat_children.rs"]
mod chat_children;
#[path = "chat_create_round_trip.rs"]
mod chat_create_round_trip;
#[path = "chat_fork.rs"]
mod chat_fork;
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
#[path = "chat_skill_files.rs"]
mod chat_skill_files;
#[path = "chat_tags.rs"]
mod chat_tags;
#[path = "chats.rs"]
mod chats;
#[path = "chats_tags.rs"]
mod chats_tags;
#[path = "create_atomicity.rs"]
mod create_atomicity;
#[path = "delegated_tasks.rs"]
mod delegated_tasks;
#[path = "devices.rs"]
mod devices;
#[path = "error_texts.rs"]
mod error_texts;
#[path = "html_previews.rs"]
mod html_previews;
#[path = "migration_atomicity.rs"]
mod migration_atomicity;
#[path = "migrations.rs"]
mod migrations;
#[path = "orchestration.rs"]
mod orchestration;
#[path = "projects.rs"]
mod projects;
#[path = "schema.rs"]
mod schema;
#[path = "session_file_path_migration.rs"]
mod session_file_path_migration;
#[path = "side_chats.rs"]
mod side_chats;
#[path = "tags.rs"]
mod tags;
#[path = "transcript_missing.rs"]
mod transcript_missing;
#[path = "turn_bookmarks.rs"]
mod turn_bookmarks;
