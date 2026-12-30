use rusqlite::{OptionalExtension, Row, Transaction, params};
use serde::Deserialize;

use crate::access::{Access, is_live_membership};
use crate::error::ApiError;
use crate::model::{Comment, Issue};
use crate::notices::{self, Kind};
use crate::store::{new_id, now};
use crate::validate::{TEXT_MAX, TITLE_MAX, bounded_text, client_id, required_text};

const SELECT: &str = "SELECT id, project_id, title, description, status, author_id, assignee_id,
     revision, created_at, updated_at FROM issues";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewIssue {
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub assignee_id: Option<String>,
    pub request_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssuePatch {
    pub revision: i64,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    /// Absent keeps the assignee; `null` clears it.
    #[serde(default, deserialize_with = "crate::validate::present")]
    pub assignee_id: Option<Option<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewComment {
    pub body: String,
    pub request_id: String,
}

fn read(row: &Row<'_>) -> rusqlite::Result<Issue> {
    Ok(Issue {
        id: row.get(0)?,
        project_id: row.get(1)?,
        title: row.get(2)?,
        description: row.get(3)?,
        status: row.get(4)?,
        author_id: row.get(5)?,
        assignee_id: row.get(6)?,
        revision: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

fn find(tx: &Transaction<'_>, filter: &str, args: &[&str]) -> Result<Option<Issue>, ApiError> {
    Ok(tx
        .query_row(
            &format!("{SELECT} WHERE {filter}"),
            rusqlite::params_from_iter(args),
            read,
        )
        .optional()?)
}

fn check_status(status: &str) -> Result<(), ApiError> {
    match status {
        "open" | "in_progress" | "done" => Ok(()),
        _ => Err(ApiError::bad_request(
            "invalid_request",
            "status must be open, in_progress or done.",
        )),
    }
}

fn check_assignee(
    tx: &Transaction<'_>,
    access: &Access,
    assignee: Option<&str>,
) -> Result<(), ApiError> {
    match assignee {
        Some(id) if !is_live_membership(tx, &access.project.id, id)? => Err(ApiError::bad_request(
            "invalid_assignee",
            "The assignee is not a member of this project.",
        )),
        _ => Ok(()),
    }
}

fn request_reused() -> ApiError {
    ApiError::conflict(
        "request_id_reused",
        "This requestId was already used for different content.",
    )
}

pub(crate) fn list(tx: &Transaction<'_>, access: &Access) -> Result<Vec<Issue>, ApiError> {
    let mut stmt = tx.prepare(&format!(
        "{SELECT} WHERE project_id = ?1 ORDER BY created_at, id"
    ))?;
    let rows = stmt.query_map([&access.project.id], read)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn get(
    tx: &Transaction<'_>,
    access: &Access,
    issue_id: &str,
) -> Result<Issue, ApiError> {
    find(
        tx,
        "id = ?1 AND project_id = ?2",
        &[issue_id, &access.project.id],
    )?
    .ok_or_else(|| ApiError::not_found("issue_not_found", "This issue is unavailable."))
}

/// Creates an issue authored by the caller's membership. A retry with the same
/// `requestId` returns the original issue, including any later edits.
pub(crate) fn create(
    tx: &Transaction<'_>,
    access: &Access,
    input: NewIssue,
) -> Result<Issue, ApiError> {
    let request_id = client_id("requestId", &input.request_id)?;
    let title = required_text("title", &input.title, TITLE_MAX)?;
    let description = bounded_text(
        "description",
        input.description.as_deref().unwrap_or(""),
        TEXT_MAX,
    )?;
    let filter = "project_id = ?1 AND author_id = ?2 AND request_id = ?3";
    let key = [
        access.project.id.as_str(),
        access.membership_id(),
        request_id.as_str(),
    ];
    if let Some(issue) = find(tx, filter, &key)? {
        return Ok(issue);
    }
    check_assignee(tx, access, input.assignee_id.as_deref())?;
    let (id, created) = (new_id(), now());
    tx.execute(
        "INSERT INTO issues (id, project_id, title, description, status, author_id, assignee_id,
           revision, request_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'open', ?5, ?6, 1, ?7, ?8, ?8)",
        params![
            id,
            access.project.id,
            title,
            description,
            access.membership_id(),
            input.assignee_id,
            request_id,
            created
        ],
    )?;
    get(tx, access, &id)
}

/// Applies a change made against `revision`; a stale revision is rejected.
pub(crate) fn update(
    tx: &Transaction<'_>,
    access: &Access,
    issue_id: &str,
    patch: IssuePatch,
) -> Result<Issue, ApiError> {
    let mut issue = get(tx, access, issue_id)?;
    if patch.revision != issue.revision {
        return Err(ApiError::conflict(
            "stale_revision",
            "This issue changed. Reload it and try again.",
        ));
    }
    if let Some(title) = patch.title {
        issue.title = required_text("title", &title, TITLE_MAX)?;
    }
    if let Some(description) = patch.description {
        issue.description = bounded_text("description", &description, TEXT_MAX)?;
    }
    let was_done = issue.status == "done";
    if let Some(status) = patch.status {
        check_status(&status)?;
        issue.status = status;
    }
    if let Some(assignee) = patch.assignee_id
        && assignee != issue.assignee_id
    {
        check_assignee(tx, access, assignee.as_deref())?;
        issue.assignee_id = assignee;
    } else if issue.status != "done"
        && let Some(id) = &issue.assignee_id
        && !is_live_membership(tx, &access.project.id, id)?
    {
        issue.assignee_id = None;
    }
    tx.execute(
        "UPDATE issues SET title = ?2, description = ?3, status = ?4, assignee_id = ?5,
           revision = revision + 1, updated_at = ?6
         WHERE id = ?1",
        params![
            issue.id,
            issue.title,
            issue.description,
            issue.status,
            issue.assignee_id,
            now()
        ],
    )?;
    if issue.status == "done" && !was_done {
        notices::theirs(tx, access, (Kind::Done, issue_id), &[&issue.author_id])?;
    }
    get(tx, access, issue_id)
}

fn read_comment(row: &Row<'_>) -> rusqlite::Result<Comment> {
    Ok(Comment {
        id: row.get(0)?,
        issue_id: row.get(1)?,
        author_id: row.get(2)?,
        body: row.get(3)?,
        created_at: row.get(4)?,
    })
}

pub(crate) fn comments(
    tx: &Transaction<'_>,
    access: &Access,
    issue_id: &str,
) -> Result<Vec<Comment>, ApiError> {
    get(tx, access, issue_id)?;
    let mut stmt = tx.prepare(
        "SELECT id, issue_id, author_id, body, created_at FROM comments
         WHERE issue_id = ?1 ORDER BY created_at, rowid",
    )?;
    let rows = stmt.query_map([issue_id], read_comment)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn add_comment(
    tx: &Transaction<'_>,
    access: &Access,
    issue_id: &str,
    input: NewComment,
) -> Result<Comment, ApiError> {
    let issue = get(tx, access, issue_id)?;
    let request_id = client_id("requestId", &input.request_id)?;
    let body = required_text("body", &input.body, TEXT_MAX)?;
    let select = "SELECT id, issue_id, author_id, body, created_at FROM comments";
    let existing = tx
        .query_row(
            &format!("{select} WHERE issue_id = ?1 AND author_id = ?2 AND request_id = ?3"),
            [issue_id, access.membership_id(), &request_id],
            read_comment,
        )
        .optional()?;
    if let Some(comment) = existing {
        return if comment.body == body {
            Ok(comment)
        } else {
            Err(request_reused())
        };
    }
    let id = new_id();
    tx.execute(
        "INSERT INTO comments (id, issue_id, author_id, body, request_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            id,
            issue_id,
            access.membership_id(),
            body,
            request_id,
            now()
        ],
    )?;
    let people = [Some(&issue.author_id), issue.assignee_id.as_ref()];
    let people: Vec<&str> = people.into_iter().flatten().map(String::as_str).collect();
    notices::theirs(tx, access, (Kind::Comment, issue_id), &people)?;
    Ok(tx.query_row(&format!("{select} WHERE id = ?1"), [&id], read_comment)?)
}
