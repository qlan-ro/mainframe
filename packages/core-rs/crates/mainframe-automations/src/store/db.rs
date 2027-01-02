use mainframe_db::{
    OpenOptions,
    actor::{ActorError, SqliteActor},
    open_sqlite,
};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, TransactionBehavior};

use crate::error::StoreError;

#[derive(Clone)]
pub struct AutomationDb {
    actor: SqliteActor<Connection, StoreError>,
}

impl From<ActorError> for StoreError {
    fn from(error: ActorError) -> Self {
        match error {
            ActorError::Io(error) => Self::Io(error),
            ActorError::Worker(what) => Self::Worker(what),
        }
    }
}

impl From<mainframe_db::DbError> for StoreError {
    fn from(error: mainframe_db::DbError) -> Self {
        match error {
            mainframe_db::DbError::Sqlite(error) => Self::Sqlite(error),
            mainframe_db::DbError::Json(error) => Self::Json(error),
            mainframe_db::DbError::Io(error) => Self::Io(error),
            other => Self::Db(other),
        }
    }
}

impl AutomationDb {
    pub async fn open(path: impl AsRef<Path>) -> Result<Self, StoreError> {
        let path: PathBuf = path.as_ref().to_path_buf();
        tokio::task::spawn_blocking(move || Self::open_blocking(&path))
            .await
            .map_err(StoreError::Task)?
    }

    fn open_blocking(path: &Path) -> Result<Self, StoreError> {
        let path = path.to_path_buf();
        let actor = SqliteActor::spawn_named("mainframe-automation-db", move || {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut conn = open_sqlite(
                &path,
                OpenOptions {
                    busy_timeout: Some(Duration::from_millis(5000)),
                },
            )?;
            mainframe_db::schema::initialize_schema(&conn)?;
            // A transaction that reads before it writes fails at once, without the wait, when another connection wrote in between.
            conn.set_transaction_behavior(TransactionBehavior::Immediate);
            Ok(conn)
        })?;
        Ok(Self { actor })
    }

    pub async fn call<F, R>(&self, f: F) -> Result<R, StoreError>
    where
        F: FnOnce(&mut Connection) -> Result<R, StoreError> + Send + 'static,
        R: Send + 'static,
    {
        self.actor
            .call_mut(move |conn| {
                // A failed operation must not retire the automation connection.
                std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| f(conn)))
                    .map_err(|_| StoreError::Panicked)?
            })
            .await
    }
}
