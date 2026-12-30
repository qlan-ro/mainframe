use axum::http::StatusCode;
use rusqlite::{OptionalExtension, Row, Transaction, params};

use super::{
    ArtifactComment, CommentCount, RequestReview, Review, reused, versions::require_version,
};
use crate::access::{Access, is_live_membership};
use crate::notices::{self, Kind};
use crate::store::{new_id, now};
use crate::validate::{TEXT_MAX, bounded_text, client_id, required_text};
use crate::{ApiError, NewComment};

const COMMENTS: &str = "SELECT id, artifact_id, version, author_id, body, created_at,
                       resolved_by, resolved_at FROM artifact_comments";
const REVIEWS: &str = "SELECT id, artifact_id, version, author_id, reviewer_id, note,
                      created_at, reviewed_at FROM artifact_reviews";

fn comment(row: &Row<'_>) -> rusqlite::Result<ArtifactComment> {
    Ok(ArtifactComment {
        id: row.get(0)?,
        artifact_id: row.get(1)?,
        version: row.get(2)?,
        author_id: row.get(3)?,
        body: row.get(4)?,
        created_at: row.get(5)?,
        resolved_by: row.get(6)?,
        resolved_at: row.get(7)?,
    })
}

fn review(row: &Row<'_>) -> rusqlite::Result<Review> {
    Ok(Review {
        id: row.get(0)?,
        artifact_id: row.get(1)?,
        version: row.get(2)?,
        author_id: row.get(3)?,
        reviewer_id: row.get(4)?,
        note: row.get(5)?,
        created_at: row.get(6)?,
        reviewed_at: row.get(7)?,
    })
}

pub(super) fn comments(
    tx: &Transaction<'_>,
    id: &str,
    n: i64,
) -> Result<Vec<ArtifactComment>, ApiError> {
    let mut stmt = tx.prepare(&format!(
        "{COMMENTS} WHERE artifact_id = ?1 AND version = ?2 ORDER BY rowid"
    ))?;
    Ok(stmt
        .query_map(params![id, n], comment)?
        .collect::<Result<_, _>>()?)
}

/// The versions before `n` that have comments, newest first.
pub(super) fn earlier(
    tx: &Transaction<'_>,
    id: &str,
    n: i64,
) -> Result<Vec<CommentCount>, ApiError> {
    let mut stmt = tx.prepare(
        "SELECT version, COUNT(*) FROM artifact_comments
          WHERE artifact_id = ?1 AND version < ?2 GROUP BY version ORDER BY version DESC",
    )?;
    let count = |row: &Row<'_>| {
        Ok(CommentCount {
            version: row.get(0)?,
            count: row.get(1)?,
        })
    };
    Ok(stmt
        .query_map(params![id, n], count)?
        .collect::<Result<_, _>>()?)
}

pub(crate) fn add_comment(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    n: i64,
    input: NewComment,
) -> Result<ArtifactComment, ApiError> {
    require_version(tx, access, id, n)?;
    let author = access.membership_id();
    let request = client_id("requestId", &input.request_id)?;
    let body = required_text("Comment", &input.body, TEXT_MAX)?;
    tx.execute("INSERT INTO artifact_comments(id, artifact_id, version, author_id, request_id, body, created_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(author_id, request_id) DO NOTHING",
        params![new_id(), id, n, author, request, body, now()])?;
    let saved = tx.query_row(
        &format!("{COMMENTS} WHERE author_id = ?1 AND request_id = ?2"),
        [author, &request],
        comment,
    )?;
    if saved.artifact_id != id || saved.version != n || saved.body != body {
        return Err(reused());
    }
    Ok(saved)
}

fn find_comment(
    tx: &Transaction<'_>,
    id: &str,
    n: i64,
    item: &str,
) -> Result<ArtifactComment, ApiError> {
    tx.query_row(
        &format!("{COMMENTS} WHERE artifact_id = ?1 AND version = ?2 AND id = ?3"),
        params![id, n, item],
        comment,
    )
    .optional()?
    .ok_or_else(|| ApiError::not_found("comment_not_found", "This comment is unavailable."))
}

pub(crate) fn resolve(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    n: i64,
    item: &str,
) -> Result<ArtifactComment, ApiError> {
    require_version(tx, access, id, n)?;
    tx.execute(
        "UPDATE artifact_comments SET resolved_by = ?4, resolved_at = ?5
                WHERE artifact_id = ?1 AND version = ?2 AND id = ?3 AND resolved_at IS NULL",
        params![id, n, item, access.membership_id(), now()],
    )?;
    find_comment(tx, id, n, item)
}

pub(crate) fn reopen(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    n: i64,
    item: &str,
) -> Result<ArtifactComment, ApiError> {
    require_version(tx, access, id, n)?;
    tx.execute(
        "UPDATE artifact_comments SET resolved_by = NULL, resolved_at = NULL
                WHERE artifact_id = ?1 AND version = ?2 AND id = ?3",
        params![id, n, item],
    )?;
    find_comment(tx, id, n, item)
}

pub(crate) fn reviews(
    tx: &Transaction<'_>,
    access: &Access,
    version: Option<(&str, i64)>,
) -> Result<Vec<Review>, ApiError> {
    let (id, n) = version.unzip();
    let mut stmt = tx.prepare(&format!(
        "{REVIEWS} WHERE artifact_id IN (SELECT id FROM artifacts WHERE project_id = ?1)
         AND (?2 IS NULL OR (artifact_id = ?2 AND version = ?3)) ORDER BY rowid DESC"
    ))?;
    Ok(stmt
        .query_map(params![access.project.id, id, n], review)?
        .collect::<Result<_, _>>()?)
}

pub(crate) fn request_review(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    n: i64,
    input: RequestReview,
) -> Result<Review, ApiError> {
    require_version(tx, access, id, n)?;
    let author = access.membership_id();
    let request = client_id("requestId", &input.request_id)?;
    let note = bounded_text("Note", &input.note, TEXT_MAX)?;
    if input.reviewer_id == author
        || !is_live_membership(tx, &access.project.id, &input.reviewer_id)?
    {
        return Err(ApiError::bad_request(
            "invalid_reviewer",
            "Choose another member of this project.",
        ));
    }
    tx.execute("INSERT INTO artifact_reviews(id, artifact_id, version, author_id, request_id, reviewer_id, note, created_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(author_id, request_id) DO NOTHING",
        params![new_id(), id, n, author, request, input.reviewer_id, note, now()])?;
    let saved = tx.query_row(
        &format!("{REVIEWS} WHERE author_id = ?1 AND request_id = ?2"),
        [author, &request],
        review,
    )?;
    if saved.artifact_id != id
        || saved.version != n
        || saved.reviewer_id != input.reviewer_id
        || saved.note != note
    {
        return Err(reused());
    }
    Ok(saved)
}

pub(crate) fn mark_reviewed(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    n: i64,
    item: &str,
) -> Result<Review, ApiError> {
    require_version(tx, access, id, n)?;
    let mut saved = tx
        .query_row(
            &format!("{REVIEWS} WHERE artifact_id = ?1 AND version = ?2 AND id = ?3"),
            params![id, n, item],
            review,
        )
        .optional()?
        .ok_or_else(|| ApiError::not_found("review_not_found", "This review is unavailable."))?;
    if saved.reviewer_id != access.membership_id() {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "reviewer_required",
            "Only the requested reviewer can mark this version reviewed.",
        ));
    }
    if saved.reviewed_at.is_none() {
        saved.reviewed_at = Some(now());
        tx.execute(
            "UPDATE artifact_reviews SET reviewed_at = ?2 WHERE id = ?1",
            params![item, saved.reviewed_at],
        )?;
        notices::theirs(tx, access, (Kind::Review, item), &[&saved.author_id])?;
    }
    Ok(saved)
}
