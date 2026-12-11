use crate::DbError;
use crate::migrate::run_versioned;
pub use crate::migrate::{Migration, add_column_if_missing};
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

macro_rules! column {
    ($version:expr, $table:literal, $column:literal, $ddl:literal) => {
        Migration {
            version: $version,
            up: |db| add_column_if_missing(db, $table, $column, $ddl),
        }
    };
}

// The chain reproduces the historical ad-hoc schema evolution exactly, in
// order. The column guards stay inside each migration body so a legacy DB (all
// columns present, `user_version` 0) upgrades to `LATEST_VERSION` without
// re-breaking.
const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        up: special::v1,
    },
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
    Migration {
        version: 19,
        up: special::v19,
    },
    column!(
        20,
        "chats",
        "session_file_path",
        "ALTER TABLE chats ADD COLUMN session_file_path TEXT"
    ),
    Migration {
        version: 21,
        up: special::v21,
    },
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
];

pub fn migrations() -> &'static [Migration] {
    MIGRATIONS
}

/// Highest migration version: the target a fresh DB stamps to.
pub const LATEST_VERSION: i64 = MIGRATIONS[MIGRATIONS.len() - 1].version;

/// Applies every migration whose version is greater than the DB's current
/// `PRAGMA user_version`, each in its own transaction that also stamps the
/// version. Legacy DBs report version 0 and re-run the whole idempotent
/// chain; fresh DBs build from scratch.
pub fn run_migrations(db: &Connection, target: i64) -> Result<(), DbError> {
    run_versioned(db, MIGRATIONS, target)
}
