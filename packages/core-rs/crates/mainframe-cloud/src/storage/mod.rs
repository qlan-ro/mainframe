//! Limits that keep one account from filling the volume every account shares.
use axum::http::StatusCode;
use rusqlite::Transaction;

use crate::error::ApiError;

pub(crate) const RECORDS_FULL: &str = "project_records_full";
/// What a stored version counts besides its content, as in `schema.sql`.
const ROW: usize = 512;
pub const GIB: u64 = 1 << 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StorageLimits {
    pub projects_per_owner: u64,
    /// Artifact versions of one project.
    pub project_bytes: u64,
    /// Artifact versions of all projects one account owns.
    pub owner_bytes: u64,
    /// Everything in the database file.
    pub service_bytes: u64,
}

impl Default for StorageLimits {
    fn default() -> Self {
        Self {
            projects_per_owner: 50,
            project_bytes: 2 * GIB,
            owner_bytes: 5 * GIB,
            service_bytes: 20 * GIB,
        }
    }
}

/// A 5xx or 429 would make clients retry, and they read 409 as somebody else's edit.
fn full(code: &'static str, message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, code, message)
}

pub(crate) fn records_full() -> ApiError {
    full(
        RECORDS_FULL,
        "This project has no room for more tasks, comments and other text. Continue in a new project.",
    )
}

pub(crate) fn service_full() -> ApiError {
    full(
        "service_storage_full",
        "This Mainframe Cloud is out of storage. Ask the person who runs it for more space.",
    )
}

fn size(bytes: u64) -> String {
    if bytes >= GIB && bytes.is_multiple_of(GIB) {
        format!("{} GiB", bytes / GIB)
    } else {
        format!("{} MiB", bytes >> 20)
    }
}

/// Bytes of the database file that hold data. Pages freed by a deletion no longer count.
pub(crate) fn used(tx: &Transaction<'_>) -> Result<u64, ApiError> {
    let pragma = |name: &str| tx.query_row(&format!("PRAGMA {name}"), [], |row| row.get(0));
    let (pages, free, page): (u64, u64, u64) = (
        pragma("page_count")?,
        pragma("freelist_count")?,
        pragma("page_size")?,
    );
    Ok((pages - free) * page)
}

/// Projects this account owns, and the bytes of their artifact versions.
fn owned(tx: &Transaction<'_>, user: &str) -> Result<(u64, u64), ApiError> {
    Ok(tx.query_row(
        "SELECT count(*), coalesce(sum(p.artifact_bytes), 0)
         FROM memberships m JOIN projects p ON p.id = m.project_id
         WHERE m.user_id = ?1 AND m.role = 'owner' AND m.ended_at IS NULL",
        [user],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?)
}

fn project_bytes(tx: &Transaction<'_>, project: &str) -> Result<u64, ApiError> {
    Ok(tx.query_row(
        "SELECT artifact_bytes FROM projects WHERE id = ?1",
        [project],
        |row| row.get(0),
    )?)
}

impl StorageLimits {
    /// Checks one more project for its creator.
    pub(crate) fn check_project(&self, tx: &Transaction<'_>, user: &str) -> Result<(), ApiError> {
        if owned(tx, user)?.0 >= self.projects_per_owner {
            return Err(ApiError::conflict(
                "project_limit",
                format!(
                    "You already own {} shared projects. Delete one you no longer need, then try again.",
                    self.projects_per_owner
                ),
            ));
        }
        if used(tx)? >= self.service_bytes {
            return Err(service_full());
        }
        Ok(())
    }

    /// Checks one more artifact version. `content` is its bundle and note.
    pub(crate) fn check_version(
        &self,
        tx: &Transaction<'_>,
        project: &str,
        content: usize,
    ) -> Result<(), ApiError> {
        let added = (content + ROW) as u64;
        if project_bytes(tx, project)? + added > self.project_bytes {
            return Err(full(
                "project_storage_full",
                format!(
                    "Artifacts in this project may use {}, and this one doesn’t fit. Publish a smaller one, or use another project.",
                    size(self.project_bytes)
                ),
            ));
        }
        let owner: String = tx.query_row(
            "SELECT user_id FROM memberships
             WHERE project_id = ?1 AND role = 'owner' AND ended_at IS NULL",
            [project],
            |row| row.get(0),
        )?;
        if owned(tx, &owner)?.1 + added > self.owner_bytes {
            return Err(full(
                "owner_storage_full",
                format!(
                    "Artifacts in all projects of this project’s owner may use {}, and this one doesn’t fit. The owner can make room by deleting a project.",
                    size(self.owner_bytes)
                ),
            ));
        }
        if used(tx)? + added > self.service_bytes {
            return Err(service_full());
        }
        Ok(())
    }

    /// Checks the next owner, so that handing projects on doesn't get around the limits.
    pub(crate) fn check_transfer(
        &self,
        tx: &Transaction<'_>,
        project: &str,
        membership: &str,
    ) -> Result<(), ApiError> {
        let user: String = tx.query_row(
            "SELECT user_id FROM memberships WHERE id = ?1",
            [membership],
            |row| row.get(0),
        )?;
        let (projects, bytes) = owned(tx, &user)?;
        if projects >= self.projects_per_owner {
            return Err(ApiError::conflict(
                "project_limit",
                format!(
                    "This member already owns {} shared projects. They have to delete one first.",
                    self.projects_per_owner
                ),
            ));
        }
        if bytes + project_bytes(tx, project)? > self.owner_bytes {
            return Err(full(
                "owner_storage_full",
                format!(
                    "This member’s projects would hold more than {} of artifacts. They have to delete one first.",
                    size(self.owner_bytes)
                ),
            ));
        }
        Ok(())
    }
}
