use crate::DbError;
pub use crate::migrate::{Migration, add_column_if_missing};
use crate::migrate::{column, run_versioned};
use rusqlite::Connection;
mod base;
mod orchestration;
mod special;
pub(crate) mod v31_segments;
mod v33_idle_compaction;
mod v34_external_mcp;
mod v39_html_previews;
mod v40_turn_bookmarks;
mod v41_automation_delegates;
mod v42_fork_segments;
mod v43_chat_children;
mod v49_stores;
mod v50_cleanup;
mod v51_artifact_drafts;
mod v52_project_folders;
mod v53_project_bots;
mod v54_chat_project_path;
mod v55_artifact_draft_bases;
mod v56_home_consults;
mod v57_chat_imports;
mod v58_handoff_proposals;
mod v59_shared_bots;
mod v60_assistant_handoffs;
mod v61_session_moves;
mod v62_continuations;
mod v63_branch_sources;
mod v64_chat_input_folders;
mod v65_branch_source_endings;
mod v66_artifact_draft_origins;
mod v67_cancelled_moves;
mod v68_personal_bots;
// Guard each column because legacy databases can have every column at version zero.
const MIGRATIONS: &[Migration] = &[
    Migration::new(1, special::v1),
    column!(
        2,
        "chats",
        "title",
        "ALTER TABLE chats ADD COLUMN title TEXT"
    ),
    column!(
        3,
        "chats",
        "mentions",
        "ALTER TABLE chats ADD COLUMN mentions TEXT DEFAULT '[]'"
    ),
    column!(
        4,
        "chats",
        "modified_files",
        "ALTER TABLE chats ADD COLUMN modified_files TEXT DEFAULT '[]'"
    ),
    column!(
        5,
        "chats",
        "plan_files",
        "ALTER TABLE chats ADD COLUMN plan_files TEXT DEFAULT '[]'"
    ),
    column!(
        6,
        "chats",
        "skill_files",
        "ALTER TABLE chats ADD COLUMN skill_files TEXT DEFAULT '[]'"
    ),
    column!(
        7,
        "chats",
        "permission_mode",
        "ALTER TABLE chats ADD COLUMN permission_mode TEXT"
    ),
    column!(
        8,
        "chats",
        "worktree_path",
        "ALTER TABLE chats ADD COLUMN worktree_path TEXT"
    ),
    column!(
        9,
        "chats",
        "branch_name",
        "ALTER TABLE chats ADD COLUMN branch_name TEXT"
    ),
    column!(
        10,
        "chats",
        "process_state",
        "ALTER TABLE chats ADD COLUMN process_state TEXT"
    ),
    column!(
        11,
        "chats",
        "last_context_tokens_input",
        "ALTER TABLE chats ADD COLUMN last_context_tokens_input INTEGER DEFAULT 0"
    ),
    column!(
        12,
        "chats",
        "todos",
        "ALTER TABLE chats ADD COLUMN todos TEXT"
    ),
    column!(
        13,
        "chats",
        "pinned",
        "ALTER TABLE chats ADD COLUMN pinned INTEGER DEFAULT 0"
    ),
    column!(
        14,
        "chats",
        "effort",
        "ALTER TABLE chats ADD COLUMN effort TEXT"
    ),
    column!(
        15,
        "chats",
        "fast",
        "ALTER TABLE chats ADD COLUMN fast INTEGER"
    ),
    column!(
        16,
        "chats",
        "ultracode",
        "ALTER TABLE chats ADD COLUMN ultracode INTEGER"
    ),
    column!(
        17,
        "chats",
        "adaptive_thinking",
        "ALTER TABLE chats ADD COLUMN adaptive_thinking INTEGER"
    ),
    column!(
        18,
        "chats",
        "detected_prs",
        "ALTER TABLE chats ADD COLUMN detected_prs TEXT DEFAULT '[]'"
    ),
    Migration::new(19, special::v19),
    column!(
        20,
        "chats",
        "session_file_path",
        "ALTER TABLE chats ADD COLUMN session_file_path TEXT"
    ),
    Migration::new(21, special::v21),
    column!(
        22,
        "projects",
        "parent_project_id",
        "ALTER TABLE projects ADD COLUMN parent_project_id TEXT REFERENCES projects(id)"
    ),
    column!(
        23,
        "devices",
        "auth_epoch",
        "ALTER TABLE devices ADD COLUMN auth_epoch INTEGER NOT NULL DEFAULT 0"
    ),
    Migration::new(24, special::v24),
    Migration::new(25, special::v25),
    // Marks a chat as automation-created (ask_agent step) so the sessions
    // sidebar can hide it from the default list.
    column!(
        26,
        "chats",
        "automation_run_id",
        "ALTER TABLE chats ADD COLUMN automation_run_id TEXT"
    ),
    // Worktree switch offers a chat has turned down. Dismissal is permanent,
    // so it has to outlive the in-memory offer registry and daemon restarts.
    column!(
        27,
        "chats",
        "dismissed_worktrees",
        "ALTER TABLE chats ADD COLUMN dismissed_worktrees TEXT"
    ),
    Migration::new(28, special::v28),
    Migration::new(29, special::v29),
    Migration::new(30, special::v30),
    // Provider segments: one chat, many provider-native sessions.
    Migration::new(31, v31_segments::up),
    // Agent orchestration (MCP server): agent provenance on chats and the
    // delegated-task table.
    Migration {
        version: orchestration::VERSION,
        up: orchestration::up,
    },
    Migration::new(33, v33_idle_compaction::up),
    Migration::new(34, v34_external_mcp::up),
    column!(
        35,
        "external_mcp_clients",
        "answer_prompts",
        "ALTER TABLE external_mcp_clients ADD COLUMN answer_prompts INTEGER NOT NULL DEFAULT 0"
    ),
    column!(
        36,
        "chats",
        "base_branch",
        "ALTER TABLE chats ADD COLUMN base_branch TEXT"
    ),
    column!(
        37,
        "chats",
        "queue_pause_reason",
        "ALTER TABLE chats ADD COLUMN queue_pause_reason TEXT"
    ),
    // The provider input an owed task result was steered as, until the
    // provider's receipt settles it (orchestration `steer_delivery.rs`).
    column!(
        38,
        "delegated_tasks",
        "steer_input_id",
        "ALTER TABLE delegated_tasks ADD COLUMN steer_input_id TEXT"
    ),
    Migration::new(39, v39_html_previews::up),
    Migration::new(40, v40_turn_bookmarks::up),
    Migration::new(41, v41_automation_delegates::up),
    Migration::new(42, v42_fork_segments::up),
    Migration::new(43, v43_chat_children::up),
    // What a delegated child ran at, kept after its session is gone.
    column!(
        44,
        "delegated_tasks",
        "effort",
        "ALTER TABLE delegated_tasks ADD COLUMN effort TEXT"
    ),
    // Set when the user sends a turn past the pause: task results pass it.
    column!(
        45,
        "chats",
        "queue_pause_admits_results",
        "ALTER TABLE chats ADD COLUMN queue_pause_admits_results INTEGER NOT NULL DEFAULT 0"
    ),
    column!(
        46,
        "chats",
        "vendor_store",
        "ALTER TABLE chats ADD COLUMN vendor_store TEXT NOT NULL DEFAULT 'owner'"
    ),
    Migration::new(47, special::v47),
    column!(
        48,
        "chats",
        "deleted_at",
        "ALTER TABLE chats ADD COLUMN deleted_at TEXT"
    ),
    Migration::new(49, v49_stores::up),
    Migration::new(50, v50_cleanup::up),
    Migration::new(51, v51_artifact_drafts::up),
    Migration::new(52, v52_project_folders::up),
    Migration::new(53, v53_project_bots::up),
    Migration::new(54, v54_chat_project_path::up),
    Migration::new(55, v55_artifact_draft_bases::up),
    Migration::new(56, v56_home_consults::up),
    Migration::new(57, v57_chat_imports::up),
    Migration::new(58, v58_handoff_proposals::up),
    Migration::new(59, v59_shared_bots::up),
    Migration::new(60, v60_assistant_handoffs::up),
    Migration::new(61, v61_session_moves::up),
    Migration::new(62, v62_continuations::up),
    Migration::new(63, v63_branch_sources::up),
    Migration::new(64, v64_chat_input_folders::up),
    Migration::new(65, v65_branch_source_endings::up),
    Migration::new(66, v66_artifact_draft_origins::up),
    Migration::new(67, v67_cancelled_moves::up),
    Migration::new(68, v68_personal_bots::up),
    column!(
        69,
        "shared_bot_definitions",
        "skills",
        "ALTER TABLE shared_bot_definitions ADD COLUMN skills TEXT NOT NULL DEFAULT '[]'"
    ),
];
pub fn migrations() -> &'static [Migration] {
    MIGRATIONS
}

pub const LATEST_VERSION: i64 = MIGRATIONS[MIGRATIONS.len() - 1].version;

pub fn run_migrations(db: &Connection, target: i64) -> Result<(), DbError> {
    run_versioned(db, MIGRATIONS, target)
}
