use std::sync::Arc;

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::StatusCode,
    response::Response,
};
use serde::Deserialize;

use crate::{
    ctx::AppCtx,
    respond::{fail, ok_empty},
    routes::body::parse_body,
};

#[derive(Deserialize)]
struct AttachBody {
    #[serde(rename = "worktreePath")]
    worktree_path: Option<String>,
    #[serde(rename = "branchName")]
    branch_name: Option<String>,
}

pub(super) async fn attach_worktree(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    let Some(b) = parse_body::<AttachBody>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Worktree path is required");
    };
    let Some(worktree_path) = b.worktree_path.filter(|s| !s.is_empty()) else {
        return fail(StatusCode::BAD_REQUEST, "Worktree path is required");
    };
    let Some(branch_name) = b.branch_name.filter(|s| !s.is_empty()) else {
        return fail(StatusCode::BAD_REQUEST, "Branch name is required");
    };
    let project_root = match attach_project_root(&ctx, &id).await {
        Ok(Some(path)) => path,
        Ok(None) => return fail(StatusCode::NOT_FOUND, "The session’s project was not found"),
        Err(err) => {
            tracing::warn!(chat_id = id, error = %err, "could not load chat project");
            return fail(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not load the session’s project",
            );
        }
    };
    let worktree_path =
        match validate_attachment(&id, &project_root, &worktree_path, &branch_name).await {
            Ok(path) => path,
            Err(status) => return fail(status, "Could not verify the linked worktree and branch"),
        };
    let cm = &ctx.chat.chat_manager;
    match cm
        .attach_worktree(&id, &worktree_path, Some(&branch_name))
        .await
    {
        Ok(()) => ok_empty(),
        Err(err) => crate::respond::fail_domain(format!("attach-worktree failed id={id}"), &err),
    }
}

async fn attach_project_root(
    ctx: &AppCtx,
    chat_id: &str,
) -> Result<Option<String>, mainframe_db::DbError> {
    let chat_id = chat_id.to_owned();
    ctx.core
        .db
        .call(move |db| {
            let Some(chat) = db.chats.get(&chat_id)? else {
                return Ok(None);
            };
            Ok(db
                .projects
                .get(&chat.project_id)?
                .map(|project| chat.bound_project_path.unwrap_or(project.path)))
        })
        .await
}

async fn validate_attachment(
    chat_id: &str,
    project: &str,
    path: &str,
    branch: &str,
) -> Result<String, StatusCode> {
    use mainframe_orchestration::errors::PortError;
    match crate::worktree_membership::check_existing_worktree(project, path).await {
        Ok((path, Some(actual))) if actual == branch => Ok(path),
        Ok(_) | Err(PortError::Public(_)) => Err(StatusCode::BAD_REQUEST),
        Err(err) => {
            tracing::warn!(chat_id, error = %err, "could not list project worktrees");
            Err(StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

#[cfg(test)]
#[path = "attach_tests.rs"]
mod tests;
