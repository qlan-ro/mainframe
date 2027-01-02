use std::path::Path;
use std::sync::{Arc, Mutex};

use chrono::{SecondsFormat, Utc};
use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};

use crate::bots::tickets::BotTickets;
use crate::error::ApiError;
use crate::identity::VerifiedMember;
use crate::storage::{self, StorageLimits};
use crate::workers::tickets::Tickets;

/// Step `n` upgrades a version `n` database to version `n + 1`.
const STEPS: [&str; 30] = [
    include_str!("schema.sql"),
    include_str!("artifacts/schema.sql"),
    include_str!("templates/schema.sql"),
    include_str!("shares/schema.sql"),
    include_str!("knowledge.sql"),
    include_str!("workers/schema.sql"),
    include_str!("bots/schema.sql"),
    "CREATE TABLE branch_sources (
       share_id TEXT PRIMARY KEY REFERENCES shares(id) ON DELETE CASCADE,
       ticket_hash BLOB UNIQUE NOT NULL
     )",
    "ALTER TABLE project_workers ADD COLUMN project_wide INTEGER NOT NULL DEFAULT 0
     CHECK (project_wide IN (0, 1))",
    include_str!("handoffs/schema.sql"),
    "ALTER TABLE projects ADD COLUMN coordinator_name TEXT;
     ALTER TABLE projects ADD COLUMN coordinator_revision INTEGER NOT NULL DEFAULT 0;",
    include_str!("invitations.sql"),
    include_str!("sessions.sql"),
    include_str!("handoffs/expiry.sql"),
    include_str!("relay/schema.sql"),
    include_str!("relay/proofs.sql"),
    include_str!("sessions_grace.sql"),
    "CREATE TABLE workspace_queues (
       workspace_id TEXT PRIMARY KEY REFERENCES worker_grants(workspace_id) ON DELETE CASCADE,
       credential_hash BLOB NOT NULL
     )",
    include_str!("notices/schema.sql"),
    include_str!("bots/editing.sql"),
    "ALTER TABLE projects ADD COLUMN shared_bot_voice INTEGER NOT NULL DEFAULT 0
       CHECK (shared_bot_voice IN (0, 1));
     ALTER TABLE projects ADD COLUMN settings_revision INTEGER NOT NULL DEFAULT 0;",
    include_str!("storage/schema.sql"),
    include_str!("activity.sql"),
    "ALTER TABLE handoff_offers ADD COLUMN completed_key TEXT",
    include_str!("shares/title.sql"),
    "ALTER TABLE shared_bots DROP COLUMN template_id;
     ALTER TABLE shared_bots DROP COLUMN template_revision;",
    include_str!("handoffs/outcomes.sql"),
    "ALTER TABLE shared_bots ADD COLUMN purpose TEXT NOT NULL DEFAULT '';
     CREATE TRIGGER purpose_recorded AFTER INSERT ON shared_bots BEGIN
       UPDATE projects SET record_bytes=record_bytes+octet_length(NEW.purpose) WHERE id=NEW.project_id;
     END;
     CREATE TRIGGER purpose_updated AFTER UPDATE OF purpose ON shared_bots BEGIN
       UPDATE projects SET record_bytes=record_bytes+octet_length(NEW.purpose)-octet_length(OLD.purpose) WHERE id=NEW.project_id;
     END;
     CREATE TRIGGER note_updated AFTER UPDATE OF text ON knowledge_entries WHEN NEW.deleted_at IS NULL BEGIN
       UPDATE projects SET record_bytes=record_bytes+octet_length(NEW.text)-octet_length(OLD.text) WHERE id=NEW.project_id;
     END;",
    include_str!("notices/kinds.sql"),
    "CREATE TABLE shared_bot_receipts (
       bot_id TEXT NOT NULL REFERENCES shared_bots(id) ON DELETE CASCADE,
       membership_id TEXT NOT NULL REFERENCES memberships(id),
       receipt TEXT UNIQUE NOT NULL,
       PRIMARY KEY (bot_id, membership_id)
     )",
];
pub(crate) const SCHEMA_VERSION: i64 = STEPS.len() as i64;

#[derive(Debug, thiserror::Error)]
pub enum CloudStoreError {
    #[error("cloud store: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("cloud store schema {found} is newer than supported {supported}")]
    NewerSchema { found: i64, supported: i64 },
    #[error("cloud store could not enable foreign keys")]
    ForeignKeysOff,
}

/// The membership database. Cloning shares one connection; every operation
/// runs on Tokio's blocking pool inside one immediate transaction.
#[derive(Clone)]
pub struct CloudStore {
    conn: Arc<Mutex<Connection>>,
    pub(crate) relay: Arc<crate::relay::Relay>,
    pub(crate) tickets: Arc<Tickets>,
    pub(crate) bot_tickets: Arc<BotTickets>,
    pub(crate) storage: StorageLimits,
}

impl std::fmt::Debug for CloudStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CloudStore").finish_non_exhaustive()
    }
}

impl CloudStore {
    /// Opens or creates the database at `path` and applies the schema.
    pub fn open(path: &Path) -> Result<Self, CloudStoreError> {
        let mut conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
        )?;
        let foreign_keys: i64 = conn.query_row("PRAGMA foreign_keys", [], |row| row.get(0))?;
        if foreign_keys != 1 {
            return Err(CloudStoreError::ForeignKeysOff);
        }
        migrate(&mut conn)?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            relay: Arc::default(),
            tickets: Arc::default(),
            bot_tickets: Arc::default(),
            storage: StorageLimits::default(),
        })
    }

    #[must_use]
    pub fn with_storage(self, storage: StorageLimits) -> Self {
        Self { storage, ..self }
    }

    /// Proves that the database answers and accepts a write lock.
    pub async fn healthy(&self) -> Result<(), ApiError> {
        self.transact(|tx| Ok(tx.query_row("SELECT 1", [], |_| Ok(()))?))
            .await
    }

    /// Closes every relay stream. New ones end at once afterwards.
    pub async fn close_streams(&self) {
        self.relay.stop().await;
    }

    /// Waits for the running write, then moves the write-ahead log into the database file.
    pub async fn flush(&self) -> Result<(), ApiError> {
        let conn = Arc::clone(&self.conn);
        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|_| ApiError::internal())?;
            guard.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?;
            Ok(())
        })
        .await
        .map_err(|_| ApiError::internal())?
    }

    /// Runs `op` in a transaction off the async executor. An error rolls back.
    pub async fn transact<T, F>(&self, op: F) -> Result<T, ApiError>
    where
        T: Send + 'static,
        F: FnOnce(&Transaction<'_>) -> Result<T, ApiError> + Send + 'static,
    {
        let conn = Arc::clone(&self.conn);
        let relay = self.relay.clone();
        let joined = tokio::task::spawn_blocking(move || {
            let mut guard = conn.lock().map_err(|_| ApiError::internal())?;
            let tx = guard.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let before = tx.total_changes();
            let value = op(&tx)?;
            if tx.total_changes() != before {
                relay.recheck(&tx)?;
            }
            tx.commit()?;
            Ok(value)
        })
        .await;
        joined.unwrap_or_else(|error| {
            tracing::error!(%error, "cloud store task failed");
            Err(ApiError::internal())
        })
    }

    /// Like `transact`, for content that must not grow the database past the service limit.
    /// Signing in, leaving and taking access away use `transact`, so they work when it is full.
    pub(crate) async fn add<T, F>(&self, op: F) -> Result<T, ApiError>
    where
        T: Send + 'static,
        F: FnOnce(&Transaction<'_>) -> Result<T, ApiError> + Send + 'static,
    {
        let most = self.storage.service_bytes;
        self.transact(move |tx| {
            let before = storage::used(tx)?;
            let value = op(tx)?;
            if storage::used(tx)? > most.max(before) {
                return Err(storage::service_full());
            }
            Ok(value)
        })
        .await
    }
}

fn migrate(conn: &mut Connection) -> Result<(), CloudStoreError> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if version > SCHEMA_VERSION {
        return Err(CloudStoreError::NewerSchema {
            found: version,
            supported: SCHEMA_VERSION,
        });
    }
    if version < SCHEMA_VERSION {
        let tx = conn.transaction()?;
        for (to, step) in (1_i64..).zip(STEPS) {
            if to > version {
                tx.execute_batch(step)?;
            }
        }
        tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        tx.commit()?;
    }
    Ok(())
}

pub(crate) fn now() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub(crate) fn new_id() -> String {
    nanoid::nanoid!()
}

/// Records the caller's current profile and returns their stable user ID.
pub(crate) fn ensure_user(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
) -> Result<String, ApiError> {
    if let Some(session) = &member.session_id {
        return tx
            .query_row(
                "SELECT u.id FROM sessions s JOIN users u ON u.id=s.user_id
           WHERE s.id=?1 AND u.subject=?2 AND s.access_until>unixepoch() AND s.expires>unixepoch()",
                params![session, member.subject],
                |r| r.get(0),
            )
            .optional()?
            .ok_or_else(ApiError::unauthenticated);
    }
    let existing: Option<String> = tx
        .query_row(
            "SELECT id FROM users WHERE subject = ?1",
            [&member.subject],
            |row| row.get(0),
        )
        .optional()?;
    let name = member.name.trim();
    if let Some(id) = existing {
        tx.execute(
            "UPDATE users SET name = ?2, updated_at = ?3
             WHERE id = ?1 AND name != ?2",
            params![id, name, now()],
        )?;
        return Ok(id);
    }
    let id = new_id();
    tx.execute(
        "INSERT INTO users (id, subject, name, updated_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, member.subject, name, now()],
    )?;
    Ok(id)
}
