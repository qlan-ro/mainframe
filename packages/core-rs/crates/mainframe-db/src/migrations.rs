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

// Guard each column because legacy databases can have every column at version zero.
const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        up: special::v1,
    },
    column!(2, "chats", "title", "TEXT"),
    column!(3, "chats", "mentions", "TEXT DEFAULT '[]'"),
    column!(4, "chats", "modified_files", "TEXT DEFAULT '[]'"),
    column!(5, "chats", "plan_files", "TEXT DEFAULT '[]'"),
    column!(6, "chats", "skill_files", "TEXT DEFAULT '[]'"),
    column!(7, "chats", "permission_mode", "TEXT"),
    column!(8, "chats", "worktree_path", "TEXT"),
    column!(9, "chats", "branch_name", "TEXT"),
    column!(10, "chats", "process_state", "TEXT"),
    column!(
        11,
        "chats",
        "last_context_tokens_input",
        "INTEGER DEFAULT 0"
    ),
    column!(12, "chats", "todos", "TEXT"),
    column!(13, "chats", "pinned", "INTEGER DEFAULT 0"),
    column!(14, "chats", "effort", "TEXT"),
    column!(15, "chats", "fast", "INTEGER"),
    column!(16, "chats", "ultracode", "INTEGER"),
    column!(17, "chats", "adaptive_thinking", "INTEGER"),
    column!(18, "chats", "detected_prs", "TEXT DEFAULT '[]'"),
    Migration {
        version: 19,
        up: special::v19,
    },
    column!(20, "chats", "session_file_path", "TEXT"),
    Migration {
        version: 21,
        up: special::v21,
    },
    column!(
        22,
        "projects",
        "parent_project_id",
        "TEXT REFERENCES projects(id)"
    ),
    column!(23, "devices", "auth_epoch", "INTEGER NOT NULL DEFAULT 0"),
    Migration {
        version: 24,
        up: special::v24,
    },
    Migration {
        version: 25,
        up: special::v25,
    },
    // Marks a chat as automation-created (ask_agent step) so the sessions
    // sidebar can hide it from the default list.
    column!(26, "chats", "automation_run_id", "TEXT"),
    // Worktree switch offers a chat has turned down. Dismissal is permanent,
    // so it has to outlive the in-memory offer registry and daemon restarts.
    column!(27, "chats", "dismissed_worktrees", "TEXT"),
    Migration {
        version: 28,
        up: special::v28,
    },
    Migration {
        version: 29,
        up: special::v29,
    },
    Migration {
        version: 30,
        up: special::v30,
    },
    // Provider segments: one chat, many provider-native sessions.
    Migration {
        version: 31,
        up: v31_segments::up,
    },
    // Agent orchestration (MCP server): agent provenance on chats and the
    // delegated-task table.
    Migration {
        version: orchestration::VERSION,
        up: orchestration::up,
    },
    Migration {
        version: 33,
        up: v33_idle_compaction::up,
    },
    Migration {
        version: 34,
        up: v34_external_mcp::up,
    },
    column!(
        35,
        "external_mcp_clients",
        "answer_prompts",
        "INTEGER NOT NULL DEFAULT 0"
    ),
    column!(36, "chats", "base_branch", "TEXT"),
    column!(37, "chats", "queue_pause_reason", "TEXT"),
    // The provider input an owed task result was steered as, until the
    // provider's receipt settles it (orchestration `steer_delivery.rs`).
    column!(38, "delegated_tasks", "steer_input_id", "TEXT"),
    Migration {
        version: 39,
        up: v39_html_previews::up,
    },
    Migration {
        version: 40,
        up: v40_turn_bookmarks::up,
    },
    Migration {
        version: 41,
        up: v41_automation_delegates::up,
    },
    Migration {
        version: 42,
        up: v42_fork_segments::up,
    },
    Migration {
        version: 43,
        up: v43_chat_children::up,
    },
    // What a delegated child ran at, kept after its session is gone.
    column!(44, "delegated_tasks", "effort", "TEXT"),
    // Set when the user sends a turn past the pause: task results pass it.
    column!(
        45,
        "chats",
        "queue_pause_admits_results",
        "INTEGER NOT NULL DEFAULT 0"
    ),
    column!(46, "chats", "vendor_store", "TEXT NOT NULL DEFAULT 'owner'"),
    Migration {
        version: 47,
        up: special::v47,
    },
    column!(48, "chats", "deleted_at", "TEXT"),
    Migration {
        version: 49,
        up: v49_stores::up,
    },
    Migration {
        version: 50,
        up: v50_cleanup::up,
    },
    // The Expo token a paired phone registered, so pushes survive a daemon restart.
    column!(51, "devices", "push_token", "TEXT"),
    Migration::new(52, v52_artifact_drafts::up),
    Migration::new(53, v53_project_folders::up),
    Migration::new(54, v54_project_bots::up),
    Migration::new(55, v55_chat_project_path::up),
    Migration::new(56, v56_artifact_draft_bases::up),
    Migration::new(57, v57_home_consults::up),
    Migration::new(58, v58_chat_imports::up),
    Migration::new(59, v59_handoff_proposals::up),
    Migration::new(60, v60_shared_bots::up),
    Migration::new(61, v61_assistant_handoffs::up),
    Migration::new(62, v62_session_moves::up),
    Migration::new(63, v63_continuations::up),
    Migration::new(64, v64_branch_sources::up),
    Migration::new(65, v65_chat_input_folders::up),
    Migration::new(66, v66_branch_source_endings::up),
    Migration::new(67, v67_artifact_draft_origins::up),
    Migration::new(68, v68_cancelled_moves::up),
    Migration::new(69, v69_personal_bots::up),
    column!(
        70,
        "shared_bot_definitions",
        "skills",
        "TEXT NOT NULL DEFAULT '[]'"
    ),
    Migration::new(71, v71_bot_lifecycle::up),
    Migration::new(72, v72_consult_messages::up),
    Migration::new(73, v73_move_requests::up),
    Migration::new(74, v74_continuation_branch::up),
    // The move that carried out an accepted request, so a retried accept is recognised.
    column!(75, "session_move_requests", "move_id", "TEXT"),
    Migration::new(76, v76_artifact_routes::up),
    // What Cloud last said about the share: its id and audience, as JSON.
    column!(77, "branch_sources", "described", "TEXT"),
    Migration::new(78, v78_person_handoffs::up),
    // Why the worker ended the share, when the owner didn't.
    column!(79, "branch_sources", "end_reason", "TEXT"),
    Migration::new(80, v80_handoffs_outlive_chats::up),
    // The Mainframe Cloud project the owner's desktop follows for this one.
    column!(81, "projects", "cloud_project_id", "TEXT"),
    Migration::new(82, v82_credentials::up),
    Migration::new(83, v83_remote_handoff_proposals::up),
    // The chat a finished move became on the owner's other worker.
    column!(84, "session_moves", "arrived_chat_id", "TEXT"),
    // What the owner of an offered chat agreed to send, as JSON.
    column!(85, "outgoing_handoffs", "agreed", "TEXT"),
    // Since when the chat rests, because its accepted copy is on its way.
    column!(86, "outgoing_handoffs", "prepared_at", "TEXT"),
    // The draft revision last published. Unknown for a draft published before this column.
    column!(87, "artifact_draft_bases", "published_revision", "INTEGER"),
    Migration::new(88, v88_removed_projects::up),
    column!(89, "chats", "failed_at", "TEXT"),
    column!(
        90,
        "devices",
        "request_previews",
        "INTEGER NOT NULL DEFAULT 0"
    ),
    Migration::new(91, v91_credential_sessions::up),
    // The task a session was started for, by the name every client gives it.
    column!(92, "chats", "task_key", "TEXT"),
    Migration::new(93, v93_todo_resolution::up),
    // New files the owner left on this worker, as JSON.
    column!(94, "session_moves", "left_out", "TEXT"),
    Migration::new(95, v95_chat_requests::up),
    Migration::new(96, v96_archive_time::up),
    column!(97, "chats", "last_answer", "TEXT"),
    Migration::new(98, v98_task_started::up),
    column!(99, "chats", "failure_reason", "TEXT"),
    // What cut the last run off, as JSON.
    column!(100, "chats", "stopped_by", "TEXT"),
    // What went on without the person's answer, as JSON.
    column!(101, "chats", "decided_alone", "TEXT"),
    // When the session was brought in from the terminal.
    column!(102, "chats", "imported_at", "TEXT"),
    // Where the person put the project in their lists.
    column!(103, "projects", "pinned_at", "TEXT"),
    column!(104, "projects", "hidden", "INTEGER NOT NULL DEFAULT 0"),
    // The place in a session that a task was made from, as JSON.
    column!(105, "todos", "source", "TEXT"),
    // When the person last wrote in the chat, on any device.
    column!(106, "chats", "last_written_at", "TEXT"),
    // The latest scheduled time that passed without a run, and why.
    column!(107, "automations", "missed_at", "INTEGER"),
    column!(108, "automations", "missed_reason", "TEXT"),
    // Up to when the person has seen what the automation did.
    column!(
        109,
        "automations",
        "news_seen_at",
        "INTEGER NOT NULL DEFAULT 0"
    ),
    // The tool calls waiting for the person's permission, as JSON.
    column!(110, "chats", "asked_calls", "TEXT"),
];
pub fn migrations() -> &'static [Migration] {
    MIGRATIONS
}

pub const LATEST_VERSION: i64 = MIGRATIONS[MIGRATIONS.len() - 1].version;

pub fn run_migrations(db: &Connection, target: i64) -> Result<(), DbError> {
    run_versioned(db, MIGRATIONS, target)
}
