use std::collections::BTreeMap;

use axum::extract::{Query, State, rejection::QueryRejection};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rusqlite::{Transaction, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::access::{PROJECT_COLUMNS, project_row};
use crate::model::{Issue, Project};
use crate::notices::{self, News, Notice};
use crate::projects::MEMBER_PROJECTS;
use crate::store::{ensure_user, now};
use crate::{ApiError, ApiResult, Caller, CloudStore, Data, VerifiedMember, access};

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

#[derive(Default)]
struct WorkspaceProjects {
    projects: Vec<Project>,
    issue_revisions: Vec<i64>,
    project_revisions: BTreeMap<String, String>,
}

impl WorkspaceProjects {
    fn read(tx: &Transaction<'_>, member: &VerifiedMember) -> Result<Self, ApiError> {
        let user = ensure_user(tx, member)?;
        // Count expired offers even before a hand-off read changes their status.
        let mut stmt = tx.prepare_cached(&format!(
            "SELECT {PROJECT_COLUMNS}, p.issues_revision,
                    p.activity || '.' || (SELECT COUNT(*) FROM handoff_offers h
                      WHERE h.project_id = p.id AND h.status = 'pending' AND h.expires_at <= ?2)
                    AS project_revision
             {MEMBER_PROJECTS}"
        ))?;
        let mut rows = stmt.query(params![user, now()])?;
        let mut result = Self::default();
        while let Some(row) = rows.next()? {
            let project = project_row(row)?;
            result.issue_revisions.push(row.get("issues_revision")?);
            result
                .project_revisions
                .insert(project.id.clone(), row.get("project_revision")?);
            result.projects.push(project);
        }
        Ok(result)
    }

    fn revision(&self, latest: i64) -> Result<String, ApiError> {
        let seen = serde_json::to_vec(&(&self.projects, &self.issue_revisions, latest))
            .map_err(|_| ApiError::internal())?;
        Ok(URL_SAFE_NO_PAD.encode(&Sha256::digest(seen)[..18]))
    }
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
            let workspace = WorkspaceProjects::read(tx, &member)?;
            let latest = notices::latest(tx, &user)?;
            let revision = workspace.revision(latest)?;
            let project_revisions = workspace.project_revisions;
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
            let projects = workspace.projects;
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
