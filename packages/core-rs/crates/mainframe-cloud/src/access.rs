use rusqlite::{OptionalExtension, Row, Transaction};

use crate::error::ApiError;
use crate::identity::VerifiedMember;
use crate::model::Project;
use crate::store::ensure_user;

/// The caller's live membership in one project.
#[derive(Debug, Clone)]
pub(crate) struct Access {
    pub project: Project,
    pub user_id: String,
    pub session_id: Option<String>,
}

impl Access {
    pub fn membership_id(&self) -> &str {
        &self.project.membership_id
    }

    pub fn is_owner(&self) -> bool {
        self.project.role == "owner"
    }

    pub fn require_owner(self) -> Result<Self, ApiError> {
        if self.is_owner() {
            Ok(self)
        } else {
            Err(ApiError::owner_required())
        }
    }
}

pub(crate) fn project_not_found() -> ApiError {
    ApiError::not_found("project_not_found", "This project is unavailable.")
}

/// Reads the columns `project_row` maps, for the caller's membership `m` in project `p`.
pub(crate) const PROJECT_COLUMNS: &str =
    "p.id, p.name, m.role, m.id, p.coordinator_name, p.coordinator_revision";

pub(crate) fn project_row(row: &Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get(0)?,
        name: row.get(1)?,
        role: row.get(2)?,
        membership_id: row.get(3)?,
        coordinator_name: row.get(4)?,
        coordinator_revision: row.get(5)?,
    })
}

/// Looks up the caller's project view, or `None` without a live membership.
pub(crate) fn project_view(
    tx: &Transaction<'_>,
    user_id: &str,
    project_id: &str,
) -> Result<Option<Project>, ApiError> {
    let project = tx
        .query_row(
            &format!(
                "SELECT {PROJECT_COLUMNS} FROM projects p
                 JOIN memberships m ON m.project_id = p.id
                 WHERE p.id = ?1 AND m.user_id = ?2 AND m.ended_at IS NULL"
            ),
            [project_id, user_id],
            project_row,
        )
        .optional()?;
    Ok(project)
}

/// Fails closed unless the caller holds a live membership in `project_id`.
/// The same error covers a missing project, so membership never leaks existence.
pub(crate) fn require_member(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    project_id: &str,
) -> Result<Access, ApiError> {
    let user_id = ensure_user(tx, member)?;
    match project_view(tx, &user_id, project_id)? {
        Some(project) => Ok(Access {
            project,
            user_id,
            session_id: member.session_id.clone(),
        }),
        None => Err(project_not_found()),
    }
}

pub(crate) fn is_live_membership(
    tx: &Transaction<'_>,
    project_id: &str,
    membership_id: &str,
) -> Result<bool, ApiError> {
    let found = tx
        .query_row(
            "SELECT 1 FROM memberships WHERE id = ?1 AND project_id = ?2 AND ended_at IS NULL",
            [membership_id, project_id],
            |_| Ok(()),
        )
        .optional()?;
    Ok(found.is_some())
}
