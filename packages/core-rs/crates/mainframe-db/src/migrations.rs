use crate::DbError;
use crate::migrate::run_versioned;
pub use crate::migrate::{Migration, add_column_if_missing};
use list::MIGRATIONS;
use rusqlite::Connection;
mod base;
mod list;
mod orchestration;
mod special;
mod v111_unread;
mod v113_started_chats;
mod v114_assistant_instructions;
mod v115_coordinator_name;
mod v116_assistant_results;
mod v117_assistant_automations;
mod v118_projectless_bots;
mod v119_bot_faces;
mod v120_assistant_follow_ups;
mod v121_assistant_briefs;
mod v122_finished_sessions;
mod v124_import_time;
mod v125_past_bot_chats;
mod v126_finished_work;
pub(crate) mod v31_segments;
mod v33_idle_compaction;
mod v34_external_mcp;
mod v39_html_previews;
mod v40_turn_bookmarks;
mod v41_automation_delegates;
mod v42_fork_segments;
mod v43_chat_children;
pub(crate) mod v49_stores;
mod v50_cleanup;
mod v52_artifact_drafts;
mod v53_project_folders;
mod v54_project_bots;
mod v55_chat_project_path;
mod v56_artifact_draft_bases;
mod v57_home_consults;
mod v58_chat_imports;
mod v59_handoff_proposals;
mod v60_shared_bots;
mod v61_assistant_handoffs;
mod v62_session_moves;
mod v63_continuations;
mod v64_branch_sources;
mod v65_chat_input_folders;
mod v66_branch_source_endings;
mod v67_artifact_draft_origins;
mod v68_cancelled_moves;
mod v69_personal_bots;
mod v71_bot_lifecycle;
mod v72_consult_messages;
mod v73_move_requests;
mod v74_continuation_branch;
mod v76_artifact_routes;
mod v78_person_handoffs;
mod v80_handoffs_outlive_chats;
mod v82_credentials;
mod v83_remote_handoff_proposals;
mod v88_removed_projects;
mod v91_credential_sessions;
mod v93_todo_resolution;
mod v95_chat_requests;
mod v96_archive_time;
pub(crate) mod v98_task_started;

pub fn migrations() -> &'static [Migration] {
    MIGRATIONS
}

pub const LATEST_VERSION: i64 = MIGRATIONS[MIGRATIONS.len() - 1].version;

pub fn run_migrations(db: &Connection, target: i64) -> Result<(), DbError> {
    run_versioned(db, MIGRATIONS, target)
}
