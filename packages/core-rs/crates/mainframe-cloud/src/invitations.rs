use chrono::{Duration, SecondsFormat, Utc};
use rusqlite::{OptionalExtension, Row, Transaction, params};

use crate::access::{project_not_found, project_view, require_member};
use crate::error::ApiError;
use crate::identity::VerifiedMember;
use crate::model::{Invitation, Project};
use crate::projects::insert_membership;
use crate::secret::{generate, hash};
use crate::store::{ensure_user, new_id, now};

const INVITATION_DAYS: i64 = 7;
const SELECT: &str =
    "SELECT i.id, i.project_id, p.name, u.name, i.expires_at, i.status, i.membership_id, m.id, u.id, i.public_key
     FROM invitations i JOIN projects p ON p.id = i.project_id
     JOIN memberships m ON m.id=i.invited_by JOIN users u ON u.id=m.user_id";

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
            inviter_name: row.get(3)?,
            inviter: mainframe_branch_channel::Peer {
                membership_id: row.get(7)?,
                user_id: row.get(8)?,
                public_key: row.get::<_, Option<String>>(9)?.unwrap_or_default(),
            },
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

#[derive(serde::Serialize)]
pub(crate) struct Created {
    #[serde(flatten)]
    invitation: Invitation,
    link: String,
}

pub(crate) fn create(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    project_id: &str,
    public_key: &str,
) -> Result<Created, ApiError> {
    let access = require_member(tx, member, project_id)?.require_owner()?;
    crate::relay::keys::register(tx, &access, public_key)?;
    let id = new_id();
    let link = format!("mainframe://invite#{}", generate());
    let expires =
        (Utc::now() + Duration::days(INVITATION_DAYS)).to_rfc3339_opts(SecondsFormat::Millis, true);
    tx.execute(
        "INSERT INTO invitations (id, project_id, link_hash, invited_by, status, created_at, expires_at,public_key)
         VALUES (?1, ?2, ?3, ?4, 'pending', ?5, ?6,?7)",
        params![id, project_id, hash(&link), access.membership_id(), now(), expires,public_key],
    )?;
    let stored = find(tx, "i.id = ?1", &[&id])?.ok_or_else(ApiError::internal)?;
    Ok(Created {
        invitation: stored.invitation,
        link,
    })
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

/// Revokes a project's pending links, or only those `inviter` created.
pub(crate) fn revoke_pending(
    tx: &Transaction<'_>,
    project_id: &str,
    inviter: Option<&str>,
) -> Result<(), ApiError> {
    tx.execute(
        "UPDATE invitations SET status = 'revoked'
         WHERE project_id = ?1 AND status = 'pending' AND (?2 IS NULL OR invited_by = ?2)",
        params![project_id, inviter],
    )?;
    Ok(())
}

pub(crate) fn rate_limit(tx: &Transaction<'_>, member: &VerifiedMember) -> Result<(), ApiError> {
    let user = ensure_user(tx, member)?;
    let attempts: i64 = tx.query_row(
        "INSERT INTO invitation_attempts VALUES (?1,unixepoch(),1)
         ON CONFLICT(user_id) DO UPDATE SET
         attempts=CASE WHEN started<=unixepoch()-60 THEN 1 ELSE attempts+1 END,
         started=CASE WHEN started<=unixepoch()-60 THEN unixepoch() ELSE started END
         RETURNING attempts",
        [user],
        |r| r.get(0),
    )?;
    if attempts > 20 {
        return Err(ApiError::new(
            axum::http::StatusCode::TOO_MANY_REQUESTS,
            "invitation_limit",
            "Too many invitation attempts. Try again in a minute.",
        ));
    }
    Ok(())
}

fn lookup(tx: &Transaction<'_>, link: &str) -> Result<Stored, ApiError> {
    tx.query_row(
        &format!("{SELECT} WHERE i.link_hash=?1"),
        [hash(link)],
        read,
    )
    .optional()?
    .ok_or_else(not_found)
}

pub(crate) fn preview(tx: &Transaction<'_>, link: &str) -> Result<Invitation, ApiError> {
    let stored = lookup(tx, link)?;
    pending(&stored)?;
    Ok(stored.invitation)
}

fn pending(stored: &Stored) -> Result<(), ApiError> {
    match stored.status.as_str() {
        "accepted" => Err(ApiError::gone(
            "invitation_used",
            "This invitation was already used.",
        )),
        "declined" => Err(ApiError::gone(
            "invitation_declined",
            "This invitation was declined.",
        )),
        "revoked" => Err(ApiError::gone(
            "invitation_revoked",
            "This invitation was revoked.",
        )),
        _ if stored.invitation.expires_at <= now() => Err(ApiError::gone(
            "invitation_expired",
            "This invitation has expired.",
        )),
        _ => Ok(()),
    }
}

fn reject_former_member(
    tx: &Transaction<'_>,
    invitation_id: &str,
    user_id: &str,
) -> Result<(), ApiError> {
    let ended_since: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM invitations i
         JOIN memberships m ON m.project_id = i.project_id
         WHERE i.id = ?1 AND m.user_id = ?2 AND m.ended_at > i.created_at)",
        [invitation_id, user_id],
        |row| row.get(0),
    )?;
    if ended_since {
        return Err(ApiError::gone(
            "membership_ended",
            "Your access ended after this link was created. Ask the owner for a new link.",
        ));
    }
    Ok(())
}

/// Accepts an invitation into a new membership. Repeating it while that
/// membership is live returns the same project; it never revives ended access.
pub(crate) fn accept(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    link: &str,
) -> Result<Project, ApiError> {
    let user_id = ensure_user(tx, member)?;
    let stored = lookup(tx, link)?;
    let project_id = stored.invitation.project_id.as_str();
    if let Some(project) = project_view(tx, &user_id, project_id)? {
        if stored.membership_id.as_ref() == Some(&project.membership_id) {
            return Ok(project);
        }
        pending(&stored)?;
        return Err(ApiError::conflict(
            "already_member",
            "You already belong to this project.",
        ));
    }
    pending(&stored)?;
    reject_former_member(tx, &stored.invitation.id, &user_id)?;
    let membership_id = insert_membership(tx, project_id, &user_id, "member")?;
    crate::workers::join(tx, project_id, &membership_id)?;
    let project = project_view(tx, &user_id, project_id)?.ok_or_else(project_not_found)?;
    tx.execute(
        "UPDATE invitations SET status = 'accepted', membership_id = ?2 WHERE id = ?1",
        params![stored.invitation.id, project.membership_id],
    )?;
    Ok(project)
}

pub(crate) fn decline(tx: &Transaction<'_>, link: &str) -> Result<(), ApiError> {
    let stored = lookup(tx, link)?;
    if stored.status == "declined" {
        return Ok(());
    }
    pending(&stored)?;
    tx.execute(
        "UPDATE invitations SET status='declined' WHERE id=?1",
        [stored.invitation.id],
    )?;
    Ok(())
}
