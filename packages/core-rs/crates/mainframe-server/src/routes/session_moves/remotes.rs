//! Where another worker could clone a session's or project's repository from.

use super::source::source;
use super::*;
use crate::respond::ok;
use axum::extract::Path;
use mainframe_git::source_remote;
use serde_json::json;

pub(super) async fn remote(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let (path, _) = source(&ctx, &id, None).await?;
    clone_source(&path).await
}

/// [`remote`] for a project, when no session of it is chosen yet.
pub(super) async fn project_remote(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let project = ctx.require_project(&id).await?;
    clone_source(project.path.as_ref()).await
}

async fn clone_source(path: &std::path::Path) -> Result<Response, ApiError> {
    let answer = match source_remote(path).await {
        Ok(Some(found)) => {
            json!({"remote":{"name":found.name,"url":found.address.as_str()},"reason":null})
        }
        Ok(None) => json!({"remote":null,"reason":"This project has no Git remote to clone from."}),
        Err(error @ ContinuationError::UnsupportedRemote(_)) => {
            json!({"remote":null,"reason":error.to_string()})
        }
        Err(error) => return Err(git_error(error)),
    };
    Ok(ok(answer))
}
