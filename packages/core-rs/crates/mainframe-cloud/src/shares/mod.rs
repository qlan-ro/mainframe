pub(crate) mod read;
pub(crate) mod source;
pub(crate) mod title;

use std::collections::HashSet;

use rusqlite::{OptionalExtension, Transaction, params};
use serde::Deserialize;

use crate::access::{Access, is_live_membership};
use crate::error::ApiError;
use crate::notices;
use crate::store::{new_id, now};
use crate::validate::client_id;
pub(crate) use read::{Share, ShareDetail, detail, list};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NewShare {
    request_id: String,
    source_id: String,
    #[serde(default, deserialize_with = "worker_id")]
    worker_id: Option<String>,
    audience: String,
    #[serde(default)]
    membership_ids: Vec<String>,
    title: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct SharePatch {
    revision: i64,
    audience: String,
    #[serde(default)]
    membership_ids: Vec<String>,
}

fn worker_id<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<String>, D::Error> {
    String::deserialize(input).map(Some)
}

pub(crate) fn unavailable() -> ApiError {
    ApiError::not_found("share_not_found", "This share is unavailable.")
}

fn validate_source(source: &str) -> Result<(), ApiError> {
    if source.strip_prefix("branch_").is_some_and(|handle| {
        (21..=64).contains(&handle.len())
            && handle
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
    }) {
        return Ok(());
    }
    Err(ApiError::bad_request(
        "invalid_source",
        "Use a branch ID from the worker.",
    ))
}

fn validate_audience(audience: &str, recipients: &[String]) -> Result<(), ApiError> {
    match audience {
        "project" if recipients.is_empty() => Ok(()),
        "selected" if !recipients.is_empty() => Ok(()),
        _ => Err(ApiError::bad_request(
            "invalid_audience",
            "Choose the whole project or select at least one member.",
        )),
    }
}

fn replace_recipients(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    recipients: &[String],
) -> Result<(), ApiError> {
    tx.execute("DELETE FROM share_recipients WHERE share_id = ?1", [id])?;
    let mut seen = HashSet::new();
    for recipient in recipients {
        if recipient == access.membership_id()
            || !seen.insert(recipient)
            || !is_live_membership(tx, &access.project.id, recipient)?
        {
            return Err(ApiError::bad_request(
                "invalid_recipient",
                "Select each teammate once and check that they still belong to the project.",
            ));
        }
        require_recipient_access(tx, id, recipient)?;
        tx.execute(
            "INSERT INTO share_recipients (share_id, membership_id) VALUES (?1, ?2)",
            [id, recipient],
        )?;
    }
    Ok(())
}

fn require_recipient_access(
    tx: &Transaction<'_>,
    id: &str,
    recipient: &str,
) -> Result<(), ApiError> {
    let allowed: bool = tx.query_row(
        "SELECT s.worker_id IS NULL OR EXISTS (
             SELECT 1 FROM eligible_worker_viewers WHERE share_id = s.id AND membership_id = ?2)
         FROM shares s WHERE s.id = ?1",
        [id, recipient],
        |row| row.get(0),
    )?;
    if !allowed {
        return Err(ApiError::bad_request(
            "worker_access_required",
            "Check each recipient's worker access. If access was restored, create a new share.",
        ));
    }
    Ok(())
}

fn retry(
    tx: &Transaction<'_>,
    access: &Access,
    input: &NewShare,
) -> Result<Option<Share>, ApiError> {
    let previous = tx
        .query_row(
            "SELECT id, source_id, revoked_at IS NOT NULL, worker_id FROM shares
             WHERE owner_id = ?1 AND request_id = ?2",
            [access.membership_id(), &input.request_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, bool>(2)?,
                    row.get::<_, Option<String>>(3)?,
                ))
            },
        )
        .optional()?;
    let Some((id, source, revoked, worker)) = previous else {
        return Ok(None);
    };
    if input.source_id != source || input.worker_id != worker {
        return Err(ApiError::conflict(
            "request_id_reused",
            "This requestId belongs to another branch.",
        ));
    }
    if revoked {
        return Err(ApiError::conflict("share_revoked", "This share has ended."));
    }
    read::get(tx, access, &id).map(Some)
}

pub(crate) fn create(
    tx: &Transaction<'_>,
    access: &Access,
    input: NewShare,
) -> Result<Share, ApiError> {
    client_id("requestId", &input.request_id)?;
    validate_source(&input.source_id)?;
    validate_audience(&input.audience, &input.membership_ids)?;
    if let Some(share) = retry(tx, access, &input)? {
        return Ok(share);
    }
    if let Some(worker) = &input.worker_id {
        crate::workers::require_grant(tx, access, worker)?;
    }
    let id = new_id();
    let inserted = tx.execute(
        "INSERT INTO shares (id, project_id, source_id, owner_id, request_id, audience, created_at, worker_id, title)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(owner_id, source_id) WHERE revoked_at IS NULL DO NOTHING",
        params![
            id,
            access.project.id,
            input.source_id,
            access.membership_id(),
            input.request_id,
            input.audience,
            now(),
            input.worker_id,
            input.title.as_deref().and_then(title::clean)
        ],
    )?;
    if inserted == 0 {
        return Err(ApiError::conflict(
            "already_shared",
            "This branch is already shared.",
        ));
    }
    replace_recipients(tx, access, &id, &input.membership_ids)?;
    notices::session(tx, access, &id, &[])?;
    read::get(tx, access, &id)
}

pub(crate) fn update(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    patch: SharePatch,
) -> Result<Share, ApiError> {
    let revision: i64 = tx
        .query_row(
            "SELECT revision FROM shares
             WHERE id = ?1 AND project_id = ?2 AND owner_id = ?3 AND revoked_at IS NULL",
            [id, &access.project.id, access.membership_id()],
            |row| row.get(0),
        )
        .optional()?
        .ok_or_else(unavailable)?;
    if patch.revision != revision {
        return Err(ApiError::conflict(
            "stale_revision",
            "The audience changed. Refresh and try again.",
        ));
    }
    validate_audience(&patch.audience, &patch.membership_ids)?;
    let before = notices::viewers(tx, id)?;
    replace_recipients(tx, access, id, &patch.membership_ids)?;
    tx.execute(
        "UPDATE shares SET audience = ?2, revision = revision + 1 WHERE id = ?1",
        [id, &patch.audience],
    )?;
    notices::session(tx, access, id, &before)?;
    read::get(tx, access, id)
}

/// Why a worker ended a share its owner hadn't stopped.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum EndReason {
    HistoryChanged,
}

impl EndReason {
    fn as_str(self) -> &'static str {
        match self {
            Self::HistoryChanged => "history_changed",
        }
    }
}

/// Ends the share. With a `reason` its recipients stay on record, so that only
/// they can read why.
pub(crate) fn revoke(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    reason: Option<EndReason>,
) -> Result<(), ApiError> {
    let changed = tx.execute(
        "UPDATE shares SET revoked_at = ?4, end_reason = ?5
         WHERE id = ?1 AND project_id = ?2 AND owner_id = ?3 AND revoked_at IS NULL",
        params![
            id,
            access.project.id,
            access.membership_id(),
            now(),
            reason.map(EndReason::as_str)
        ],
    )?;
    if changed == 0 {
        return Err(unavailable());
    }
    if reason.is_none() {
        tx.execute("DELETE FROM share_recipients WHERE share_id = ?1", [id])?;
    }
    Ok(())
}
