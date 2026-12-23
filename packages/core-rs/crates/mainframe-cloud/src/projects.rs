use rusqlite::{OptionalExtension, Transaction, params};

use crate::access::{
    Access, PROJECT_COLUMNS, is_live_membership, project_not_found, project_row, project_view,
    require_member,
};
use crate::error::ApiError;
use crate::identity::VerifiedMember;
use crate::model::{Member, Profile, Project};
use crate::storage::StorageLimits;
use crate::store::{ensure_user, new_id, now};
use crate::validate::{NAME_MAX, client_id, required_text};

pub(crate) fn me(tx: &Transaction<'_>, member: &VerifiedMember) -> Result<Profile, ApiError> {
    let id = ensure_user(tx, member)?;
    let profile = tx.query_row("SELECT id, name FROM users WHERE id = ?1", [&id], |row| {
        Ok(Profile {
            id: row.get(0)?,
            name: row.get(1)?,
        })
    })?;
    Ok(profile)
}

pub(crate) fn list(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
) -> Result<Vec<Project>, ApiError> {
    let user_id = ensure_user(tx, member)?;
    let mut stmt = tx.prepare(&format!(
        "SELECT {PROJECT_COLUMNS} FROM projects p
         JOIN memberships m ON m.project_id = p.id
         WHERE m.user_id = ?1 AND m.ended_at IS NULL
         ORDER BY p.name COLLATE NOCASE, p.id"
    ))?;
    let rows = stmt.query_map([&user_id], project_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Creates a project under its local ID. A repeat by the owner returns it unchanged.
pub(crate) fn create(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    limits: &StorageLimits,
    id: &str,
    name: &str,
) -> Result<Project, ApiError> {
    let id = client_id("id", id)?;
    let retired: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM retired_projects WHERE id=?1)",
        [&id],
        |row| row.get(0),
    )?;
    if retired {
        return Err(ApiError::conflict(
            "project_retired",
            "This project was deleted. Create a new project to share it.",
        ));
    }
    let name = required_text("name", name, NAME_MAX)?;
    let user_id = ensure_user(tx, member)?;
    let exists = tx
        .query_row("SELECT 1 FROM projects WHERE id = ?1", [&id], |_| Ok(()))
        .optional()?
        .is_some();
    if exists {
        return match project_view(tx, &user_id, &id)? {
            Some(project) if project.role == "owner" => Ok(project),
            _ => Err(ApiError::conflict(
                "project_exists",
                "A project with this ID already exists.",
            )),
        };
    }
    limits.check_project(tx, &user_id)?;
    let created = now();
    tx.execute(
        "INSERT INTO projects (id, name, created_at) VALUES (?1, ?2, ?3)",
        params![id, name, created],
    )?;
    insert_membership(tx, &new_id(), &id, &user_id, "owner")?;
    project_view(tx, &user_id, &id)?.ok_or_else(project_not_found)
}

pub(crate) fn insert_membership(
    tx: &Transaction<'_>,
    id: &str,
    project_id: &str,
    user_id: &str,
    role: &str,
) -> Result<(), ApiError> {
    tx.execute(
        "INSERT INTO memberships (id, project_id, user_id, role, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, project_id, user_id, role, now()],
    )?;
    Ok(())
}

pub(crate) fn members(tx: &Transaction<'_>, access: &Access) -> Result<Vec<Member>, ApiError> {
    let mut stmt = tx.prepare(
        "SELECT u.id, u.name, m.id, m.role FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.project_id = ?1 AND m.ended_at IS NULL
         ORDER BY m.role = 'member', m.created_at, m.id",
    )?;
    let rows = stmt.query_map([&access.project.id], |row| {
        Ok(Member {
            id: row.get(0)?,
            name: row.get(1)?,
            membership_id: row.get(2)?,
            role: row.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Ends a membership: the owner removes someone, or a member leaves.
/// Unfinished issues assigned to that membership become unassigned.
pub(crate) fn remove_member(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    project_id: &str,
    membership_id: &str,
) -> Result<(), ApiError> {
    let access = require_member(tx, member, project_id)?;
    let leaving = access.membership_id() == membership_id;
    if leaving && access.is_owner() {
        return Err(ApiError::conflict(
            "owner_must_transfer",
            "Transfer ownership to another member before leaving.",
        ));
    }
    if !leaving && !access.is_owner() {
        return Err(ApiError::owner_required());
    }
    let target_exists = tx
        .query_row(
            "SELECT 1 FROM memberships WHERE id = ?1 AND project_id = ?2",
            [membership_id, project_id],
            |_| Ok(()),
        )
        .optional()?
        .is_some();
    if !target_exists {
        return Err(ApiError::not_found(
            "member_not_found",
            "This member is not in the project.",
        ));
    }
    crate::workers::end_membership(tx, membership_id)?;
    crate::handoffs::withdraw_for(tx, project_id, membership_id)?;
    let ended = now();
    let newly_ended = tx.execute(
        "UPDATE memberships SET ended_at = ?2 WHERE id = ?1 AND ended_at IS NULL",
        params![membership_id, ended],
    )? > 0;
    // A repeated removal must not revoke links created since.
    if newly_ended {
        crate::invitations::revoke_pending(tx, project_id, leaving.then_some(membership_id))?;
    }
    tx.execute(
        "UPDATE issues SET assignee_id = NULL, revision = revision + 1, updated_at = ?3
         WHERE project_id = ?1 AND assignee_id = ?2 AND status != 'done'",
        params![project_id, membership_id, ended],
    )?;
    Ok(())
}

/// Makes another live member the owner; the caller becomes a member.
pub(crate) fn transfer(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    limits: &StorageLimits,
    project_id: &str,
    membership_id: &str,
) -> Result<Project, ApiError> {
    let access = require_member(tx, member, project_id)?;
    if !access.is_owner() && is_owner_membership(tx, project_id, membership_id)? {
        return Ok(access.project);
    }
    let access = access.require_owner()?;
    if access.membership_id() == membership_id {
        return Ok(access.project);
    }
    if !is_live_membership(tx, project_id, membership_id)? {
        return Err(ApiError::not_found(
            "member_not_found",
            "This member is not in the project.",
        ));
    }
    limits.check_transfer(tx, project_id, membership_id)?;
    tx.execute(
        "UPDATE memberships SET role = 'member' WHERE id = ?1",
        [access.membership_id()],
    )?;
    tx.execute(
        "UPDATE memberships SET role = 'owner' WHERE id = ?1",
        [membership_id],
    )?;
    // The owner always belongs to a selected audience, so it just changed.
    tx.execute(
        "UPDATE shared_bots SET audience_changes = audience_changes + 1
         WHERE project_id = ?1 AND audience = 'selected'",
        [project_id],
    )?;
    Ok(Project {
        role: "member".into(),
        ..access.project
    })
}

fn is_owner_membership(
    tx: &Transaction<'_>,
    project_id: &str,
    membership_id: &str,
) -> Result<bool, ApiError> {
    let found = tx
        .query_row(
            "SELECT 1 FROM memberships
             WHERE id = ?1 AND project_id = ?2 AND role = 'owner' AND ended_at IS NULL",
            [membership_id, project_id],
            |_| Ok(()),
        )
        .optional()?;
    Ok(found.is_some())
}

pub(crate) fn delete(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    project_id: &str,
) -> Result<(), ApiError> {
    require_member(tx, member, project_id)?.require_owner()?;
    tx.execute("INSERT INTO retired_projects(id) VALUES(?1)", [project_id])?;
    tx.execute("DELETE FROM projects WHERE id = ?1", [project_id])?;
    Ok(())
}

/// A deleted project keeps its ID reserved, so this is certain for one that existed.
pub(crate) fn is_deleted(tx: &Transaction<'_>, project_id: &str) -> Result<bool, ApiError> {
    let mut retired = tx.prepare_cached("SELECT 1 FROM retired_projects WHERE id = ?1")?;
    Ok(retired.exists([project_id])?)
}
