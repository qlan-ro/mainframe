use crate::DbError;
use rusqlite::Connection;

/// What is known about each credential, never its value: `label` names the
/// slot the keychain keeps it in. Existing automation labels join at boot,
/// because only the credential store can list them.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS credentials (
             id TEXT PRIMARY KEY,
             name TEXT NOT NULL,
             purpose TEXT NOT NULL CHECK (purpose IN ('agent', 'automation', 'voice')),
             hosts TEXT NOT NULL,
             access TEXT NOT NULL CHECK (access IN ('read', 'read_write')),
             label TEXT NOT NULL UNIQUE,
             created_at TEXT NOT NULL,
             updated_at TEXT NOT NULL,
             last_used_at TEXT
         );
         CREATE UNIQUE INDEX IF NOT EXISTS idx_credentials_agent_name
             ON credentials(name COLLATE NOCASE) WHERE purpose = 'agent';
         CREATE UNIQUE INDEX IF NOT EXISTS idx_credentials_one_voice
             ON credentials(purpose) WHERE purpose = 'voice';
         CREATE TABLE IF NOT EXISTS credential_grants (
             id TEXT PRIMARY KEY,
             credential_id TEXT NOT NULL REFERENCES credentials(id) ON DELETE CASCADE,
             project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
             bot_id TEXT REFERENCES project_bots(id) ON DELETE CASCADE,
             access TEXT NOT NULL CHECK (access IN ('read', 'read_write')),
             duration TEXT NOT NULL CHECK (duration IN ('once', 'chat', 'always')),
             chat_id TEXT REFERENCES chats(id) ON DELETE CASCADE,
             created_at TEXT NOT NULL,
             CHECK ((project_id IS NULL) <> (bot_id IS NULL)),
             CHECK ((duration = 'always') = (chat_id IS NULL)),
             CHECK (duration <> 'always' OR bot_id IS NOT NULL)
         );
         CREATE INDEX IF NOT EXISTS idx_credential_grants_credential
             ON credential_grants(credential_id);
         CREATE INDEX IF NOT EXISTS idx_credential_grants_project ON credential_grants(project_id);
         CREATE INDEX IF NOT EXISTS idx_credential_grants_bot ON credential_grants(bot_id);
         CREATE INDEX IF NOT EXISTS idx_credential_grants_chat ON credential_grants(chat_id);
         CREATE TABLE IF NOT EXISTS credential_signing_key (
             singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
             public_key TEXT NOT NULL,
             registered_at TEXT NOT NULL
         );",
    )?;
    Ok(())
}
