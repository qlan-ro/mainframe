use rusqlite::{OptionalExtension, Row, Transaction, params};

use super::{IssueLink, Publish, Snapshot, Version, bundle, discussion, library, reused};
use crate::access::Access;
use crate::storage::StorageLimits;
use crate::store::{new_id, now};
use crate::validate::{TEXT_MAX, bounded_text, client_id};
use crate::{ApiError, issues};

const SELECT: &str = "SELECT artifact_id, version, author_id, created_at, note, overwrite";

fn read(row: &Row<'_>) -> rusqlite::Result<Version> {
    Ok(Version {
        artifact_id: row.get(0)?,
        version: row.get(1)?,
        author_id: row.get(2)?,
        created_at: row.get(3)?,
        note: row.get(4)?,
        overwrite: row.get(5)?,
    })
}

fn retry(
    tx: &Transaction<'_>,
    access: &Access,
    input: &Publish,
    encoded: &str,
) -> Result<Option<Version>, ApiError> {
    let found = tx
        .query_row(
            &format!(
                "{SELECT}, initial_folder_id, bundle = ?3 FROM artifact_versions
                  WHERE author_id = ?1 AND request_id = ?2"
            ),
            [access.membership_id(), &input.request_id, encoded],
            |row| {
                Ok((
                    read(row)?,
                    row.get::<_, Option<String>>(6)?,
                    row.get::<_, bool>(7)?,
                ))
            },
        )
        .optional()?;
    let Some((version, folder, same_bundle)) = found else {
        return Ok(None);
    };
    let original = (version.version != 1).then_some(&version.artifact_id);
    if original != input.artifact_id.as_ref()
        || version.version - 1 != input.expected_version
        || version.overwrite != input.overwrite
        || folder != input.folder_id
        || version.note != input.note
        || !same_bundle
    {
        return Err(reused());
    }
    Ok(Some(version))
}

fn destination(tx: &Transaction<'_>, access: &Access, input: &Publish) -> Result<String, ApiError> {
    if let Some(id) = &input.artifact_id {
        let artifact = library::get(tx, access, id)?;
        if input.folder_id.is_some() {
            return Err(ApiError::bad_request(
                "invalid_request",
                "Move the artifact separately.",
            ));
        }
        if artifact.latest_version != input.expected_version {
            return Err(ApiError::conflict(
                "version_conflict",
                format!(
                    "Version {} is current. Review it before overwriting.",
                    artifact.latest_version
                ),
            ));
        }
        if artifact.archived {
            return Err(ApiError::conflict(
                "artifact_archived",
                "Unarchive this artifact before publishing.",
            ));
        }
        tx.execute(
            "UPDATE artifacts SET latest_version = latest_version + 1 WHERE id = ?1",
            [id],
        )?;
        return Ok(id.clone());
    }
    if input.expected_version != 0 || input.overwrite {
        return Err(ApiError::bad_request(
            "invalid_request",
            "New artifacts start at version zero.",
        ));
    }
    library::check_folder(tx, access, input.folder_id.as_deref())?;
    let id = new_id();
    tx.execute(
        "INSERT INTO artifacts (id, project_id, title, folder_id, latest_version)
                VALUES (?1, ?2, ?3, ?4, 1)",
        params![id, access.project.id, input.bundle.title, input.folder_id],
    )?;
    Ok(id)
}

pub(crate) fn publish(
    tx: &Transaction<'_>,
    access: &Access,
    limits: &StorageLimits,
    mut input: Publish,
) -> Result<Version, ApiError> {
    client_id("requestId", &input.request_id)?;
    bounded_text("Note", &input.note, TEXT_MAX)?;
    let encoded = bundle::encode(&mut input.bundle)?;
    if let Some(previous) = retry(tx, access, &input, &encoded)? {
        return Ok(previous);
    }
    limits.check_version(tx, &access.project.id, encoded.len() + input.note.len())?;
    let id = destination(tx, access, &input)?;
    let version = Version {
        artifact_id: id,
        version: input.expected_version + 1,
        author_id: access.membership_id().to_owned(),
        created_at: now(),
        note: input.note,
        overwrite: input.overwrite,
    };
    tx.execute(
        "INSERT INTO artifact_versions
         (artifact_id, version, author_id, created_at, note, overwrite, request_id, initial_folder_id, bundle)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![version.artifact_id, version.version, version.author_id, version.created_at,
                version.note, version.overwrite, input.request_id, input.folder_id, encoded],
    )?;
    if version.version == 1 {
        crate::notices::artifact(tx, access, &version.artifact_id)?;
    }
    Ok(version)
}

pub(crate) fn history(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
) -> Result<Vec<Version>, ApiError> {
    library::get(tx, access, id)?;
    let mut stmt = tx.prepare(&format!(
        "{SELECT} FROM artifact_versions WHERE artifact_id = ?1 ORDER BY version DESC"
    ))?;
    Ok(stmt.query_map([id], read)?.collect::<Result<_, _>>()?)
}

fn missing() -> ApiError {
    ApiError::not_found("version_not_found", "This artifact version is unavailable.")
}

pub(crate) fn require_version(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    number: i64,
) -> Result<(), ApiError> {
    let artifact = library::get(tx, access, id)?;
    if !(1..=artifact.latest_version).contains(&number) {
        return Err(missing());
    }
    Ok(())
}

pub(crate) fn snapshot(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    number: Option<i64>,
) -> Result<Snapshot, ApiError> {
    let artifact = library::get(tx, access, id)?;
    let n = number.unwrap_or(artifact.latest_version);
    let (version, encoded) = tx
        .query_row(
            &format!(
                "{SELECT}, bundle FROM artifact_versions WHERE artifact_id = ?1 AND version = ?2"
            ),
            params![id, n],
            |row| Ok((read(row)?, row.get::<_, String>(6)?)),
        )
        .optional()?
        .ok_or_else(missing)?;
    let mut stmt = tx.prepare(
        "SELECT issue_id FROM artifact_issue_links WHERE artifact_id = ?1 AND version = ?2 ORDER BY rowid",
    )?;
    let issue_ids = stmt
        .query_map(params![id, n], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    Ok(Snapshot {
        artifact,
        version,
        bundle: serde_json::from_str(&encoded).map_err(|_| ApiError::internal())?,
        issue_ids,
        comments: discussion::comments(tx, id, n)?,
        earlier_comments: discussion::earlier(tx, id, n)?,
        reviews: discussion::reviews(tx, access, Some((id, n)))?,
    })
}

pub(crate) fn link(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    n: i64,
    input: IssueLink,
) -> Result<IssueLink, ApiError> {
    require_version(tx, access, id, n)?;
    issues::get(tx, access, &input.issue_id)?;
    tx.execute(
        "INSERT INTO artifact_issue_links (artifact_id, version, issue_id) VALUES (?1, ?2, ?3)
                ON CONFLICT DO NOTHING",
        params![id, n, input.issue_id],
    )?;
    Ok(input)
}

pub(crate) fn linked(
    tx: &Transaction<'_>,
    access: &Access,
    issue: &str,
) -> Result<Vec<Version>, ApiError> {
    issues::get(tx, access, issue)?;
    let mut stmt = tx.prepare(&format!(
        "{SELECT} FROM artifact_versions JOIN artifact_issue_links USING(artifact_id, version)
         WHERE issue_id = ?1 ORDER BY created_at DESC"
    ))?;
    Ok(stmt.query_map([issue], read)?.collect::<Result<_, _>>()?)
}
