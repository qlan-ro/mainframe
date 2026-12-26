use crate::DbError;
use rusqlite::Connection;

/// Approvals for one address or for every session. They live apart from
/// `credential_grants`, where an older app would read them as lasting ones for
/// any address. That table stays, empty, for such an app's own grants, and the
/// triggers end the approvals of both when the rules or the key change.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS credential_approvals (
             id TEXT PRIMARY KEY,
             credential_id TEXT NOT NULL REFERENCES credentials(id) ON DELETE CASCADE,
             project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
             bot_id TEXT REFERENCES project_bots(id) ON DELETE CASCADE,
             access TEXT NOT NULL CHECK (access IN ('read', 'read_write')),
             duration TEXT NOT NULL CHECK (duration IN ('once', 'chat', 'always')),
             chat_id TEXT REFERENCES chats(id) ON DELETE CASCADE,
             created_at TEXT NOT NULL,
             target TEXT,
             CHECK (project_id IS NULL OR bot_id IS NULL),
             CHECK (duration = 'always' OR project_id IS NOT NULL OR bot_id IS NOT NULL),
             CHECK ((duration = 'always') = (chat_id IS NULL)),
             CHECK (duration <> 'always' OR project_id IS NULL)
         );
         INSERT INTO credential_approvals
             (id, credential_id, project_id, bot_id, access, duration, chat_id, created_at)
             SELECT id, credential_id, project_id, bot_id, access, duration, chat_id, created_at
             FROM credential_grants;
         DELETE FROM credential_grants;
         CREATE INDEX IF NOT EXISTS idx_credential_approvals_credential
             ON credential_approvals(credential_id);
         CREATE INDEX IF NOT EXISTS idx_credential_approvals_project
             ON credential_approvals(project_id);
         CREATE INDEX IF NOT EXISTS idx_credential_approvals_bot ON credential_approvals(bot_id);
         CREATE INDEX IF NOT EXISTS idx_credential_approvals_chat ON credential_approvals(chat_id);
         CREATE TRIGGER IF NOT EXISTS reset_credential_access
         AFTER UPDATE OF hosts, access ON credentials
         WHEN OLD.hosts <> NEW.hosts OR OLD.access <> NEW.access
         BEGIN
             DELETE FROM credential_approvals WHERE credential_id = OLD.id;
             DELETE FROM credential_grants WHERE credential_id = OLD.id;
         END;
         CREATE TRIGGER IF NOT EXISTS reset_credential_key AFTER DELETE ON credential_signing_key
         BEGIN
             DELETE FROM credential_approvals;
             DELETE FROM credential_grants;
         END;",
    )?;
    Ok(())
}
