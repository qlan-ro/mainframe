//! The `DatabaseManager` handle, migration runner, schema, and the
//! repositories.
//!
//! Repositories are synchronous; `actor::SqliteActor` serializes async access.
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

use std::path::Path;
use std::rc::Rc;

use mainframe_types::http_status::{HttpStatus, StatusKind};
use rusqlite::Connection;

pub mod actor;
pub mod artifact_drafts;
pub mod artifact_previews;
pub mod assistant_automations;
mod assistant_handoffs;
pub mod idle_compaction;
pub mod idle_compaction_queue;
pub mod sql_types;
mod sqlite;
pub use sqlite::{OpenOptions, open_sqlite};
pub mod branch_sources;
mod chat_assignments;
mod chat_handoffs;
mod chat_native_sessions;
mod chat_segments;
mod chat_segments_fork;
mod chat_segments_repo;
mod chat_segments_switch;
mod chat_tags;
pub mod chats;
pub mod cleanup;
pub mod continuations;
pub mod credential_grants;
pub mod credentials;
mod delegated_tasks;
mod devices;
mod external_mcp;
#[cfg(test)]
mod external_mcp_tests;
pub mod html_previews;
pub mod migrate;
pub mod migrations;
pub mod orchestration;
pub mod person_handoffs;
mod personal_bots;
mod project_bot_consults;
mod project_bot_lifecycle;
mod project_bot_settings;
mod project_bots;
mod project_folders;
mod project_handoffs;
mod projects;
mod relocation;
mod remote_handoffs;
pub mod schema;
pub mod session_move_requests;
pub mod session_moves;
mod settings;
mod settings_kv;
pub mod shared_bots;
mod side_chats;
mod tag_color;
mod tags;
pub mod turn_bookmarks;
mod validate_tag_name;

pub use assistant_handoffs::{AssistantHandoff, HandoffMode};
pub use chat_handoffs::HandoffsRepository;
pub use chat_segments::{RecordOutcome, SegmentResultDelta, SegmentsRepository};
pub use chat_tags::ChatTagsRepository;
pub use chats::{
    ChatListFilters, ChatsRepository, ClearedWorktreeBase, ForkInsert, PendingFork, VendorStore,
};
pub use delegated_tasks::DelegatedTasksRepository;
pub use devices::DevicesRepository;
pub use external_mcp::ExternalMcpRepository;
pub use html_previews::HtmlPreviewsRepository;
pub use project_bot_consults::{AskedConsult, ConsultQuestion, ConsultReservation};
pub use project_bot_lifecycle::{BotRemoval, CoordinatorReplace};
pub use project_bot_settings::BotSettingsSave;
pub use project_bots::{BotCreate, InstructionsSave, NameHolder, ProjectBotsRepository};
pub use project_folders::NewNamedProject;
pub use project_handoffs::{HandoffElsewhere, HandoffProposal, HandoffStatus, handoff_request_id};
pub use projects::ProjectsRepository;
pub use settings::SettingsRepository;
pub use tags::TagsRepository;
pub use validate_tag_name::validate_tag_name;

/// Fallible-operation error for the whole DB layer. The texts of `NotFound`,
/// `Invalid` and `Invariant` reach REST bodies verbatim, so they are part of the
/// wire contract.
#[derive(Debug, thiserror::Error)]
pub enum DbError {
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    /// The worker thread that owns the connection could not take or answer
    /// the request.
    #[error("database worker {0}")]
    Worker(&'static str),
    /// A row the operation names does not exist (`Tag not found: rust`).
    #[error("{entity} not found: {id}")]
    NotFound { entity: &'static str, id: String },
    /// The caller's input breaks a rule the store enforces: an invalid tag
    /// name, a protected row.
    #[error("{0}")]
    Invalid(String),
    /// Stored rows, or a file the layer just wrote, contradict an invariant
    /// the operation relies on. Never the caller's fault.
    #[error("{0}")]
    Invariant(String),
}

impl HttpStatus for DbError {
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::NotFound { .. } => StatusKind::NotFound,
            Self::Invalid(_) => StatusKind::BadRequest,
            Self::Sqlite(_)
            | Self::Json(_)
            | Self::Io(_)
            | Self::Worker(_)
            | Self::Invariant(_) => StatusKind::Internal,
        }
    }
}

/// Serialize a serde enum to its wire/DB string (e.g. `ChatStatus::Active` →
/// `"active"`).
pub(crate) fn enum_to_db_string<T: serde::Serialize>(value: &T) -> Result<String, DbError> {
    match serde_json::to_value(value)? {
        serde_json::Value::String(s) => Ok(s),
        other => Err(DbError::Invariant(format!(
            "expected string enum, got {other}"
        ))),
    }
}

/// Owns the single SQLite connection and exposes the repositories. The
/// connection is shared with each repository via `Rc<Connection>`
/// (single-threaded, synchronous — one shared handle).
pub struct DatabaseManager {
    db: Rc<Connection>,
    pub projects: ProjectsRepository,
    pub chats: ChatsRepository,
    pub settings: SettingsRepository,
    pub devices: DevicesRepository,
    pub external_mcp: ExternalMcpRepository,
    pub tags: TagsRepository,
    pub chat_tags: ChatTagsRepository,
    pub segments: SegmentsRepository,
    pub handoffs: HandoffsRepository,
    pub delegated_tasks: DelegatedTasksRepository,
    pub html_previews: HtmlPreviewsRepository,
    pub project_bots: ProjectBotsRepository,
}

impl DatabaseManager {
    /// Opens the daemon database at `db_path` (`<dataDir>/mainframe.db`). A
    /// database found only at `legacy_db_path` is moved there first; if that
    /// move fails, the legacy database is opened for this boot instead.
    pub fn new(db_path: &Path, legacy_db_path: &Path) -> Result<Self, DbError> {
        let configured = db_path;
        let db_path = relocation::resolve_database_path(db_path, legacy_db_path);
        if let Some(dir) = db_path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        Self::open_configured(&db_path, configured)
    }

    /// Opens the DB at `db_path` (creating it if absent), applies the WAL +
    /// foreign-keys pragmas, and runs the migration chain.
    pub fn open(db_path: &Path) -> Result<Self, DbError> {
        Self::open_configured(db_path, db_path)
    }

    pub fn file_path(&self) -> Result<std::path::PathBuf, DbError> {
        self.db
            .path()
            .filter(|s| !s.is_empty())
            .map(Into::into)
            .ok_or_else(|| DbError::Invariant("Expected a file-backed database".into()))
    }

    fn open_configured(db_path: &Path, configured: &Path) -> Result<Self, DbError> {
        let conn = open_sqlite(db_path, OpenOptions::default())?;

        if configured != db_path {
            conn.execute_batch("CREATE TEMP TABLE configured_path(path TEXT)")?;
            conn.execute(
                "INSERT INTO configured_path VALUES (?)",
                [configured
                    .to_str()
                    .ok_or_else(|| DbError::Invalid("Invalid database path".into()))?],
            )?;
        }
        schema::initialize_schema(&conn)?;

        let db = Rc::new(conn);
        let projects = ProjectsRepository::new(Rc::clone(&db));
        let tags = TagsRepository::new(Rc::clone(&db));
        let chat_tags = ChatTagsRepository::new(Rc::clone(&db));
        let chats = ChatsRepository::new(Rc::clone(&db));
        let settings = SettingsRepository::new(Rc::clone(&db));
        let devices = DevicesRepository::new(Rc::clone(&db));
        let external_mcp = ExternalMcpRepository::new(Rc::clone(&db));
        let segments = SegmentsRepository::new(Rc::clone(&db));
        let handoffs = HandoffsRepository::new(Rc::clone(&db));
        let delegated_tasks = DelegatedTasksRepository::new(Rc::clone(&db));
        let html_previews = HtmlPreviewsRepository::new(Rc::clone(&db));
        let project_bots = ProjectBotsRepository::new(Rc::clone(&db));

        Ok(Self {
            db,
            projects,
            chats,
            settings,
            devices,
            external_mcp,
            tags,
            chat_tags,
            segments,
            handoffs,
            delegated_tasks,
            html_previews,
            project_bots,
        })
    }

    /// The raw connection, for tests that corrupt or inspect the schema.
    pub fn connection(&self) -> &Connection {
        &self.db
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn creates_the_database_under_a_new_data_directory() {
        let root = tempdir().unwrap();
        let db_path = root.path().join("configured").join("mainframe.db");
        let legacy_db = root.path().join("legacy").join("mainframe.db");

        drop(DatabaseManager::new(&db_path, &legacy_db).unwrap());

        assert!(db_path.exists());
        assert!(!root.path().join("legacy").exists());
    }

    #[test]
    fn opens_a_moved_legacy_database_with_its_data() {
        let root = tempdir().unwrap();
        let db_path = root.path().join("configured").join("mainframe.db");
        let legacy_db = root.path().join("mainframe.db");
        let conn = Connection::open(&legacy_db).unwrap();
        conn.execute_batch("CREATE TABLE migration_proof (value TEXT); INSERT INTO migration_proof VALUES ('kept');").unwrap();
        drop(conn);

        let db = DatabaseManager::new(&db_path, &legacy_db).unwrap();
        let value: String = db
            .connection()
            .query_row("SELECT value FROM migration_proof", [], |row| row.get(0))
            .unwrap();

        assert_eq!(value, "kept");
        assert!(!legacy_db.exists());
    }
}

#[cfg(test)]
mod consolidation_tests;
