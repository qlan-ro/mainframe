//! Each plugin with `storage` gets its own `data.db`, opened with the same
//! handle discipline as the daemon database: one connection confined to a
//! dedicated OS thread (`mainframe_db::actor::SqliteActor`), with every query
//! serialized onto it.

use std::path::Path;
use std::time::Duration;

use mainframe_db::{
    OpenOptions,
    actor::{ActorError, SqliteActor},
    open_sqlite,
};
use rusqlite::Connection;

use crate::PluginError;

pub type PluginSqlite = SqliteActor<Connection, PluginError>;

/// How long a statement waits on a lock held by another connection (outside
/// writers such as the `todos` skill open `data.db` directly) before failing
/// with `SQLITE_BUSY`. Matches the automations store.
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);

impl From<ActorError> for PluginError {
    fn from(error: ActorError) -> Self {
        match error {
            ActorError::Io(error) => Self::Io(error),
            ActorError::Worker(what) => Self::Worker(what),
        }
    }
}

/// Opens (creating the parent dirs of) the plugin's `data.db` on a dedicated
/// worker thread with the shared pragmas and a 5 s busy timeout. Open
/// failures surface synchronously.
pub(crate) fn open_plugin_db(db_path: &Path) -> Result<PluginSqlite, PluginError> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let path = db_path.to_path_buf();
    SqliteActor::spawn_named("mainframe-plugin-db", move || {
        let options = OpenOptions {
            busy_timeout: Some(BUSY_TIMEOUT),
        };
        Ok::<_, PluginError>(open_sqlite(&path, options)?)
    })
}
