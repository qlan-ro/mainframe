//! Migration 31: provider segments. A chat owns an ordered list of segments,
//! each running on one provider-native session; `chats` keeps the active
//! segment's session columns as a mirror.

use rusqlite::Connection;

use crate::DbError;

const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS chat_native_sessions (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  adapter_id TEXT NOT NULL,
  native_session_id TEXT,
  session_file_path TEXT,
  borrowed_from_chat_id TEXT,
  model TEXT,
  tuning TEXT,
  last_context_total_tokens INTEGER,
  last_context_max_tokens INTEGER,
  last_context_tokens_input INTEGER,
  transcript_missing INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_native_sessions_chat ON chat_native_sessions(chat_id);
CREATE INDEX IF NOT EXISTS idx_native_sessions_native_id ON chat_native_sessions(native_session_id);

CREATE TABLE IF NOT EXISTS chat_segments (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  native_session_ref TEXT NOT NULL REFERENCES chat_native_sessions(id),
  kind TEXT NOT NULL CHECK (kind IN ('initial','provider_switch','context_reset')),
  start_marker TEXT,
  end_bound_message_id TEXT,
  end_bound_at TEXT,
  first_message_id TEXT,
  last_message_id TEXT,
  turn_count INTEGER NOT NULL DEFAULT 0,
  total_cost REAL NOT NULL DEFAULT 0,
  total_tokens_input INTEGER NOT NULL DEFAULT 0,
  total_tokens_output INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  closed_at TEXT,
  UNIQUE (chat_id, ordinal)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_segments_one_active
  ON chat_segments(chat_id) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS chat_handoffs (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  target_segment_id TEXT NOT NULL REFERENCES chat_segments(id) ON DELETE CASCADE,
  strategy TEXT NOT NULL CHECK (strategy IN ('delta','full')),
  covered_from_ordinal INTEGER NOT NULL,
  covered_to_ordinal INTEGER NOT NULL,
  item_count INTEGER NOT NULL,
  omitted_count INTEGER NOT NULL,
  budget_bytes INTEGER NOT NULL,
  used_bytes INTEGER NOT NULL,
  fell_back_to_fresh INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('pending','delivered','superseded')),
  created_at TEXT NOT NULL,
  delivered_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_handoffs_one_live
  ON chat_handoffs(target_segment_id) WHERE status != 'superseded';
"#;

// A nullable OR predicate makes SQLite scan every chat even when given an id.
macro_rules! seed_sql {
    ($filter:literal) => {
        [
            concat!(
                "
  INSERT INTO chat_native_sessions (
    id, chat_id, adapter_id, native_session_id, session_file_path, borrowed_from_chat_id,
    model, tuning, last_context_total_tokens, last_context_max_tokens,
    last_context_tokens_input, transcript_missing, created_at, updated_at)
  SELECT 'ns_' || c.id, c.id, c.adapter_id, c.claude_session_id, c.session_file_path, NULL,
    c.model, NULL, c.last_context_total_tokens, c.last_context_max_tokens,
    c.last_context_tokens_input, COALESCE(c.transcript_missing, 0), c.created_at, c.updated_at
  FROM chats c
  WHERE NOT EXISTS (SELECT 1 FROM chat_segments s WHERE s.chat_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM chat_native_sessions n WHERE n.id = 'ns_' || c.id)",
                $filter
            ),
            concat!(
                "
  INSERT INTO chat_segments (
    id, chat_id, ordinal, native_session_ref, kind, start_marker,
    turn_count, total_cost, total_tokens_input, total_tokens_output, created_at, closed_at)
  SELECT 'seg_' || c.id, c.id, 0, 'ns_' || c.id, 'initial', NULL,
    0, COALESCE(c.total_cost, 0), COALESCE(c.total_tokens_input, 0),
    COALESCE(c.total_tokens_output, 0), c.created_at, NULL
  FROM chats c
  WHERE NOT EXISTS (SELECT 1 FROM chat_segments s WHERE s.chat_id = c.id)
    AND EXISTS (SELECT 1 FROM chat_native_sessions n WHERE n.id = 'ns_' || c.id)",
                $filter
            ),
        ]
    };
}

const SEED_CHAT_SQL: [&str; 2] = seed_sql!(" AND c.id = ?1");
const BACKFILL_SQL: [&str; 2] = seed_sql!("");

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(SCHEMA_SQL)?;
    seed(db, None)
}

/// Seeds the native-session row and the initial segment for one chat, or for
/// every chat that has none when `chat_id` is `None`.
pub(crate) fn seed(db: &Connection, chat_id: Option<&str>) -> Result<(), DbError> {
    let statements = match chat_id {
        Some(_) => SEED_CHAT_SQL,
        None => BACKFILL_SQL,
    };
    for sql in statements {
        db.execute(sql, rusqlite::params_from_iter(chat_id))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use rusqlite::{Connection, StatementStatus};

    #[test]
    fn seeding_one_chat_avoids_full_scans() {
        let db = Connection::open_in_memory().unwrap();
        crate::migrations::run_migrations(&db, 31).unwrap();
        db.execute_batch(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at)
             VALUES ('p', 'p', '/p', 't', 't');
             INSERT INTO chats (id, adapter_id, project_id, created_at, updated_at)
             VALUES ('a', 'claude', 'p', 't', 't'), ('b', 'codex', 'p', 't', 't');",
        )
        .unwrap();

        for sql in super::SEED_CHAT_SQL {
            let mut stmt = db.prepare(sql).unwrap();
            assert_eq!(stmt.execute(["b"]).unwrap(), 1);
            assert_eq!(stmt.get_status(StatementStatus::FullscanStep), 0);
        }
    }
}
