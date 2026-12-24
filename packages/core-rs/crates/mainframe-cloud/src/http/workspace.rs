use std::collections::BTreeMap;

use axum::extract::{Query, State, rejection::QueryRejection};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rusqlite::Transaction;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::model::{Issue, Project};
use crate::notices::{self, News, Notice};
use crate::store::{ensure_user, now};
use crate::{ApiError, ApiResult, Caller, CloudStore, Data, access, projects};

/// What the client already has.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Known {
    revision: Option<String>,
    since: Option<i64>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(super) enum Workspace {
    #[serde(rename_all = "camelCase")]
    Unchanged {
        unchanged: bool,
        revision: String,
        notices_cursor: i64,
        project_revisions: BTreeMap<String, String>,
    },
    #[serde(rename_all = "camelCase")]
    Snapshot {
        revision: String,
        notices_cursor: i64,
        project_revisions: BTreeMap<String, String>,
        notices: Vec<Notice>,
        projects: Vec<Project>,
        issues: Vec<Issue>,
    },
}

/// Covers everything a snapshot shows without reading the issues themselves.
fn revision(tx: &Transaction<'_>, projects: &[Project], latest: i64) -> Result<String, ApiError> {
    let mut stmt = tx.prepare_cached("SELECT issues_revision FROM projects WHERE id = ?1")?;
    let mut issues = Vec::with_capacity(projects.len());
    for project in projects {
        issues.push(stmt.query_row([&project.id], |row| row.get::<_, i64>(0))?);
    }
    let seen = serde_json::to_vec(&(projects, issues, latest)).map_err(|_| ApiError::internal())?;
    Ok(URL_SAFE_NO_PAD.encode(&Sha256::digest(seen)[..18]))
}

/// Changes with anything the apps read per project besides its issues. An offer that ran out
/// counts before a read of the hand-offs marks it.
fn project_revisions(
    tx: &Transaction<'_>,
    projects: &[Project],
) -> Result<BTreeMap<String, String>, ApiError> {
    let mut stmt = tx.prepare_cached(
        "SELECT activity || '.' || (SELECT COUNT(*) FROM handoff_offers h
           WHERE h.project_id = p.id AND h.status = 'pending' AND h.expires_at <= ?2)
         FROM projects p WHERE p.id = ?1",
    )?;
    let now = now();
    let mut revisions = BTreeMap::new();
    for Project { id, .. } in projects {
        let revision = stmt.query_row([id, &now], |row| row.get(0))?;
        revisions.insert(id.clone(), revision);
    }
    Ok(revisions)
}

pub(super) async fn workspace(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    query: Result<Query<Known>, QueryRejection>,
) -> ApiResult<Workspace> {
    let Query(known) =
        query.map_err(|error| ApiError::bad_request("invalid_request", error.body_text()))?;
    store
        .transact(move |tx| {
            let user = ensure_user(tx, &member)?;
            let projects = projects::list(tx, &member)?;
            let latest = notices::latest(tx, &user)?;
            let revision = revision(tx, &projects, latest)?;
            let project_revisions = project_revisions(tx, &projects)?;
            let caught_up = known.since.is_none_or(|since| since >= latest);
            if caught_up && known.revision.as_ref() == Some(&revision) {
                return Ok(Workspace::Unchanged {
                    unchanged: true,
                    revision,
                    notices_cursor: latest,
                    project_revisions,
                });
            }
            let News { notices, cursor } = match known.since {
                Some(since) => notices::after(tx, &user, since)?,
                None => News {
                    notices: Vec::new(),
                    cursor: latest,
                },
            };
            let mut issues = Vec::new();
            for project in &projects {
                let membership = access::require_member(tx, &member, &project.id)?;
                issues.extend(crate::issues::list(tx, &membership)?);
            }
            Ok(Workspace::Snapshot {
                revision,
                notices_cursor: cursor,
                project_revisions,
                notices,
                projects,
                issues,
            })
        })
        .await
        .map(Data)
}
