//! `GET /api/projects/:id/git/checkout` — exact read-only checkout snapshot
//! (branch, full HEAD commit hash, ahead/behind, dirty count), optionally
//! scoped to a validated linked worktree of the project.

use std::sync::Arc;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use mainframe_orchestration::errors::PortError;
use serde::Deserialize;

use crate::async_err::internal_error;
use crate::ctx::AppCtx;
use crate::respond::{fail, ok};
use crate::worktree_membership::check_existing_worktree;

use super::{get_effective_path, git_error_message};

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CheckoutQuery {
    pub(super) chat_id: Option<String>,
    pub(super) worktree_path: Option<String>,
}

async fn resolve_checkout_path(
    base_path: String,
    worktree_path: Option<&str>,
) -> Result<String, Response> {
    let Some(requested) = worktree_path.filter(|s| !s.is_empty()) else {
        return Ok(base_path);
    };
    if let (Ok(base_canon), Ok(req_canon)) = (
        tokio::fs::canonicalize(&base_path).await,
        tokio::fs::canonicalize(requested).await,
    ) && base_canon == req_canon
    {
        return Ok(base_path);
    }
    match check_existing_worktree(&base_path, requested).await {
        Ok((canonical, _)) => Ok(canonical),
        Err(PortError::Public(err)) => Err(fail(StatusCode::BAD_REQUEST, err.message)),
        Err(err) => Err(internal_error("Failed to verify linked worktree", &err)),
    }
}

pub(super) async fn checkout(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<CheckoutQuery>,
) -> Response {
    let base_path = match get_effective_path(&ctx, &id, q.chat_id.as_deref()).await {
        Ok(Some(p)) => p,
        Ok(None) => return crate::respond::ApiError::project_not_found().into_response(),
        Err(e) => return internal_error("Failed to resolve project path", &e),
    };
    let target_path = match resolve_checkout_path(base_path, q.worktree_path.as_deref()).await {
        Ok(path) => path,
        Err(resp) => return resp,
    };
    match ctx
        .core
        .git
        .for_project(target_path.clone())
        .checkout_status()
        .await
    {
        Ok(status) => ok(status),
        Err(e) => crate::respond::fail_internal(
            format!("Failed to read git checkout target_path={target_path}"),
            &e,
            git_error_message(&e),
        ),
    }
}
