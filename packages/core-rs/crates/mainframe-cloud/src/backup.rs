//! Copies of the Cloud database. Artifact bundles are rows in it, so one file holds everything.
use rusqlite::{Connection, OpenFlags};
use std::{
    ffi::OsString,
    fs::{self, File, OpenOptions},
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

use crate::store::SCHEMA_VERSION;

/// A running backup writes to its partial file far more often than this.
const ABANDONED: Duration = Duration::from_secs(60 * 60);

#[derive(Debug, thiserror::Error)]
pub enum BackupError {
    #[error("{0} already exists")]
    Exists(PathBuf),
    #[error("{0} is not a Cloud database")]
    NotCloud(PathBuf),
    #[error("the copy uses schema {found}, and this version supports up to {supported}")]
    NewerSchema { found: i64, supported: i64 },
    #[error("integrity check failed: {0}")]
    Damaged(String),
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("file: {0}")]
    File(#[from] std::io::Error),
}

fn beside(path: &Path, suffix: &str) -> PathBuf {
    let mut name = OsString::from(path);
    name.push(suffix);
    name.into()
}

fn directory(path: &Path) -> &Path {
    path.parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or(Path::new("."))
}

/// Creates the file with access for its owner only. It must not exist yet.
fn private(path: &Path) -> std::io::Result<File> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(path)
}

fn persist(partial: &Path, target: &Path) -> std::io::Result<()> {
    File::open(partial)?.sync_all()?;
    fs::rename(partial, target)?;
    File::open(directory(target))?.sync_all()
}

/// Writes one consistent moment of the database at `source` to `target`, while others keep writing.
pub fn create(source: &Path, target: &Path) -> Result<(), BackupError> {
    if target.exists() {
        return Err(BackupError::Exists(target.into()));
    }
    let partial = beside(target, ".partial");
    let written = write_copy(source, &partial).and_then(|()| Ok(persist(&partial, target)?));
    if written.is_err() && partial.exists() {
        fs::remove_file(&partial)?;
    }
    written
}

fn write_copy(source: &Path, partial: &Path) -> Result<(), BackupError> {
    if partial.exists() {
        fs::remove_file(partial)?;
    }
    let conn = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    conn.execute_batch("PRAGMA busy_timeout = 5000; PRAGMA temp_store = MEMORY;")?;
    // SQLite accepts an existing file for VACUUM INTO only while it is empty.
    drop(private(partial)?);
    conn.execute("VACUUM INTO ?1", [partial.to_string_lossy()])?;
    verify(partial)
}

/// Checks the pages, the references between rows and the schema version of a closed copy.
pub fn verify(path: &Path) -> Result<(), BackupError> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let found: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if found > SCHEMA_VERSION {
        return Err(BackupError::NewerSchema {
            found,
            supported: SCHEMA_VERSION,
        });
    }
    if found < 1 || !conn.table_exists(None, "memberships")? {
        return Err(BackupError::NotCloud(path.into()));
    }
    let report: String = conn.query_row("PRAGMA integrity_check(1)", [], |row| row.get(0))?;
    if report != "ok" {
        return Err(BackupError::Damaged(report));
    }
    if conn.prepare("PRAGMA foreign_key_check")?.exists([])? {
        return Err(BackupError::Damaged("a row refers to a missing one".into()));
    }
    Ok(())
}

/// A raw copy may still ask for a write-ahead log. Without one it is a single file again.
fn settle(path: &Path) -> Result<(), BackupError> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    conn.query_row("PRAGMA journal_mode = DELETE", [], |_| Ok(()))?;
    Ok(())
}

/// Sessions that were signed out after the copy was made must not work again.
fn end_sessions(path: &Path) -> Result<(), BackupError> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    if conn.table_exists(None, "sessions")? {
        conn.execute_batch("PRAGMA foreign_keys = ON; DELETE FROM sessions;")?;
    }
    Ok(())
}

/// Copies `source` to `partial` and leaves it checked, without sessions and on disk.
fn prepare(source: &Path, partial: &Path) -> Result<(), BackupError> {
    std::io::copy(&mut File::open(source)?, &mut private(partial)?)?;
    settle(partial)?;
    verify(partial)?;
    end_sessions(partial)?;
    Ok(File::open(partial)?.sync_all()?)
}

/// Puts a checked copy of `source` in place of `target` and returns where the old files went.
/// The caller must hold the instance lock.
pub fn restore(source: &Path, target: &Path, stamp: &str) -> Result<Option<PathBuf>, BackupError> {
    let partial = beside(target, ".partial");
    // SQLite would replay a journal that a crashed restore left behind into the new copy.
    for suffix in ["", "-journal", "-wal", "-shm"] {
        let left = beside(&partial, suffix);
        if left.exists() {
            fs::remove_file(left)?;
        }
    }
    let prepared = prepare(source, &partial);
    if prepared.is_err() && partial.exists() {
        fs::remove_file(&partial)?;
    }
    prepared?;
    let old = beside(target, &format!(".replaced-{stamp}"));
    if old.exists() {
        return Err(BackupError::Exists(old));
    }
    let mut replaced = None;
    // The log goes first. A crash in between then never leaves it next to the restored file.
    for suffix in ["-wal", "-shm", ""] {
        let current = beside(target, suffix);
        if current.exists() {
            fs::rename(current, beside(&old, suffix))?;
            replaced = Some(old.clone());
        }
    }
    persist(&partial, target)?;
    Ok(replaced)
}

/// Deletes `cloud-*.db.partial` files that a crashed backup left behind.
pub fn prune_partials(directory: &Path) -> Result<usize, BackupError> {
    let now = SystemTime::now();
    let mut removed = 0;
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        let name = entry.file_name();
        let partial = name
            .to_str()
            .is_some_and(|name| name.starts_with("cloud-") && name.ends_with(".db.partial"));
        // Another backup may rename its file at any moment.
        let modified = entry.metadata().and_then(|file| file.modified());
        let age = modified.ok().and_then(|time| now.duration_since(time).ok());
        if partial && age.is_some_and(|age| age > ABANDONED) {
            fs::remove_file(entry.path())?;
            removed += 1;
        }
    }
    Ok(removed)
}

/// Deletes all but the newest `keep` copies named `cloud-*.db`, whose names sort by time.
pub fn prune(directory: &Path, keep: usize) -> Result<usize, BackupError> {
    let mut copies = Vec::new();
    for entry in fs::read_dir(directory)? {
        let name = entry?.file_name();
        if name
            .to_str()
            .is_some_and(|name| name.starts_with("cloud-") && name.ends_with(".db"))
        {
            copies.push(name);
        }
    }
    copies.sort_unstable();
    let excess = copies.len().saturating_sub(keep);
    for name in &copies[..excess] {
        fs::remove_file(directory.join(name))?;
    }
    Ok(excess)
}
