use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    if crate::migrate::has_column(db, "credential_grants", "target")? {
        return Ok(());
    }
    db.execute_batch(
        "ALTER TABLE credential_grants RENAME TO scoped_grants;
         CREATE TABLE IF NOT EXISTS credential_grants (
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
         INSERT INTO credential_grants
             (id, credential_id, project_id, bot_id, access, duration, chat_id, created_at)
             SELECT id, credential_id, project_id, bot_id, access, duration, chat_id, created_at FROM scoped_grants;
         DROP TABLE scoped_grants;
         CREATE INDEX IF NOT EXISTS idx_credential_grants_credential
             ON credential_grants(credential_id);
         CREATE INDEX IF NOT EXISTS idx_credential_grants_project ON credential_grants(project_id);
         CREATE INDEX IF NOT EXISTS idx_credential_grants_bot ON credential_grants(bot_id);
         CREATE INDEX IF NOT EXISTS idx_credential_grants_chat ON credential_grants(chat_id);
         CREATE TRIGGER reset_credential_access AFTER UPDATE OF hosts, access ON credentials
         WHEN OLD.hosts <> NEW.hosts OR OLD.access <> NEW.access
         BEGIN
             DELETE FROM credential_grants WHERE credential_id = OLD.id;
         END;",
    )?;
    Ok(())
}
