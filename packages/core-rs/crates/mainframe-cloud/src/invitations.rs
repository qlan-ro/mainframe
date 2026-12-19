use chrono::{Duration, SecondsFormat, Utc};
use rusqlite::{OptionalExtension, Row, Transaction, params};

use crate::access::{project_view, require_member};
use crate::error::ApiError;
use crate::identity::{VerifiedMember, is_plausible_email, normalize_email};
use crate::model::{Invitation, Project};
use crate::projects::insert_membership;
use crate::store::{ensure_user, new_id, now};

const INVITATION_DAYS: i64 = 7;
const SELECT: &str =
    "SELECT i.id, i.project_id, p.name, i.email, i.expires_at, i.status, i.membership_id
     FROM invitations i JOIN projects p ON p.id = i.project_id";

struct Stored {
    invitation: Invitation,
    status: String,
    membership_id: Option<String>,
}

fn read(row: &Row<'_>) -> rusqlite::Result<Stored> {
    Ok(Stored {
        invitation: Invitation {
            id: row.get(0)?,
            project_id: row.get(1)?,
            project_name: row.get(2)?,
            email: row.get(3)?,
            expires_at: row.get(4)?,
        },
        status: row.get(5)?,
        membership_id: row.get(6)?,
    })
}

fn not_found() -> ApiError {
    ApiError::not_found("invitation_not_found", "This invitation is unavailable.")
}

fn query(tx: &Transaction<'_>, filter: &str, args: &[&str]) -> Result<Vec<Invitation>, ApiError> {
    let mut stmt = tx.prepare(&format!(
        "{SELECT} WHERE {filter} ORDER BY i.created_at, i.id"
    ))?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), read)?;
    Ok(rows
        .map(|row| row.map(|stored| stored.invitation))
        .collect::<Result<_, _>>()?)
}

fn find(tx: &Transaction<'_>, filter: &str, args: &[&str]) -> Result<Option<Stored>, ApiError> {
    let sql = format!("{SELECT} WHERE {filter}");
    Ok(tx
        .query_row(&sql, rusqlite::params_from_iter(args), read)
        .optional()?)
}

/// Invites an email address. A retry while the invitation is pending returns it.
pub(crate) fn create(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    project_id: &str,
    email: &str,
) -> Result<Invitation, ApiError> {
    let access = require_member(tx, member, project_id)?.require_owner()?;
    if !is_plausible_email(email) {
        return Err(ApiError::bad_request(
            "invalid_request",
            "Enter a valid email address.",
        ));
    }
    let email = normalize_email(email);
    let already_member = tx
        .query_row(
            "SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
             WHERE m.project_id = ?1 AND m.ended_at IS NULL AND lower(u.email) = ?2",
            [project_id, &email],
            |_| Ok(()),
        )
        .optional()?;
    if already_member.is_some() {
        return Err(ApiError::conflict(
            "already_member",
            "This person is already a member.",
        ));
    }
    let current = now();
    let pending =
        "i.project_id = ?1 AND i.email = ?2 AND i.status = 'pending' AND i.expires_at > ?3";
    if let Some(stored) = find(tx, pending, &[project_id, &email, &current])? {
        return Ok(stored.invitation);
    }
    let id = new_id();
    let expires =
        (Utc::now() + Duration::days(INVITATION_DAYS)).to_rfc3339_opts(SecondsFormat::Millis, true);
    tx.execute(
        "INSERT INTO invitations (id, project_id, email, invited_by, status, created_at, expires_at)
         VALUES (?1, ?2, ?3, ?4, 'pending', ?5, ?6)",
        params![id, project_id, email, access.membership_id(), current, expires],
    )?;
    find(tx, "i.id = ?1", &[&id])?
        .map(|stored| stored.invitation)
        .ok_or_else(ApiError::internal)
}

pub(crate) fn list_for_project(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    project_id: &str,
) -> Result<Vec<Invitation>, ApiError> {
    require_member(tx, member, project_id)?.require_owner()?;
    let filter = "i.project_id = ?1 AND i.status = 'pending' AND i.expires_at > ?2";
    query(tx, filter, &[project_id, &now()])
}

pub(crate) fn revoke(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    project_id: &str,
    invitation_id: &str,
) -> Result<(), ApiError> {
    require_member(tx, member, project_id)?.require_owner()?;
    let stored = find(
        tx,
        "i.id = ?1 AND i.project_id = ?2",
        &[invitation_id, project_id],
    )?
    .ok_or_else(not_found)?;
    match stored.status.as_str() {
        "accepted" => Err(ApiError::conflict(
            "invitation_accepted",
            "This invitation was already accepted.",
        )),
        "pending" => {
            tx.execute(
                "UPDATE invitations SET status = 'revoked' WHERE id = ?1",
                [invitation_id],
            )?;
            Ok(())
        }
        _ => Ok(()),
    }
}

pub(crate) fn list_mine(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
) -> Result<Vec<Invitation>, ApiError> {
    ensure_user(tx, member)?;
    let filter = "i.email = ?1 AND i.status = 'pending' AND i.expires_at > ?2";
    query(tx, filter, &[&member.normalized_email(), &now()])
}

/// Loads an invitation addressed to the caller's verified email.
fn find_mine(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    invitation_id: &str,
) -> Result<Stored, ApiError> {
    find(
        tx,
        "i.id = ?1 AND i.email = ?2",
        &[invitation_id, &member.normalized_email()],
    )?
    .ok_or_else(not_found)
}

/// The outcome of accepting an invitation that is no longer pending or live.
fn settled(
    tx: &Transaction<'_>,
    user_id: &str,
    stored: &Stored,
) -> Option<Result<Project, ApiError>> {
    let gone = |code, message: &str| Some(Err(ApiError::gone(code, message)));
    match stored.status.as_str() {
        "accepted" => Some(
            project_view(tx, user_id, &stored.invitation.project_id).and_then(|view| {
                view.filter(|project| {
                    stored.membership_id.as_deref() == Some(project.membership_id.as_str())
                })
                .ok_or_else(|| {
                    ApiError::gone("invitation_used", "This invitation was already used.")
                })
            }),
        ),
        "declined" => gone("invitation_declined", "This invitation was declined."),
        "revoked" => gone("invitation_revoked", "This invitation was revoked."),
        _ if stored.invitation.expires_at <= now() => {
            gone("invitation_expired", "This invitation has expired.")
        }
        _ => None,
    }
}

/// Accepts an invitation into a new membership. Repeating it while that
/// membership is live returns the same project; it never revives ended access.
pub(crate) fn accept(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    invitation_id: &str,
) -> Result<Project, ApiError> {
    let user_id = ensure_user(tx, member)?;
    let stored = find_mine(tx, member, invitation_id)?;
    let project_id = stored.invitation.project_id.as_str();
    if let Some(result) = settled(tx, &user_id, &stored) {
        return result;
    }
    let project = match project_view(tx, &user_id, project_id)? {
        Some(project) => project,
        None => {
            let membership_id = insert_membership(tx, project_id, &user_id, "member")?;
            crate::workers::join(tx, project_id, &membership_id)?;
            let name = stored.invitation.project_name.clone();
            Project {
                id: project_id.to_owned(),
                name,
                role: "member".into(),
                membership_id,
            }
        }
    };
    tx.execute(
        "UPDATE invitations SET status = 'accepted', membership_id = ?2 WHERE id = ?1",
        params![invitation_id, project.membership_id],
    )?;
    Ok(project)
}

pub(crate) fn decline(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    invitation_id: &str,
) -> Result<(), ApiError> {
    ensure_user(tx, member)?;
    let stored = find_mine(tx, member, invitation_id)?;
    match stored.status.as_str() {
        "accepted" => Err(ApiError::conflict(
            "invitation_accepted",
            "This invitation was already accepted.",
        )),
        "pending" => {
            tx.execute(
                "UPDATE invitations SET status = 'declined' WHERE id = ?1",
                [invitation_id],
            )?;
            Ok(())
        }
        _ => Ok(()),
    }
}
