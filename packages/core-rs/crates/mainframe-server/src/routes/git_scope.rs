//! Project/chat/folder target resolution for Git, worktree, file, search, launch and LSP routes.
//!
//! When `folder` is given (pre-send draft selection), it is validated against
//! the project's current registered folders and their linked worktrees, with no
//! fallback to the primary folder.

use std::collections::HashMap;
use std::path::Path;

use axum::http::StatusCode;
use mainframe_acp::session_setup::same_path;
use mainframe_services::workspace::{ScopeError, noted_worktree};
use serde::Deserialize;
use serde_json::Value;

use crate::ctx::AppCtx;
use crate::respond::ApiError;
use crate::routes::project_folders::{FolderSelectionError, resolve_working_folder};
use crate::worktree_membership::check_existing_worktree;

/// `?chatId=&folder=` query params shared by project-scoped git and worktree routes.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GitScopeQuery {
    pub(crate) chat_id: Option<String>,
    pub(crate) folder: Option<String>,
}

#[derive(PartialEq, Eq)]
pub(crate) struct ResolvedGitScope {
    pub(crate) path: String,
    pub(crate) root: String,
}

async fn linked_worktree(
    ctx: &AppCtx,
    project_id: &str,
    requested: &str,
) -> Result<Option<ResolvedGitScope>, ApiError> {
    let project = ctx.require_project(project_id).await?;
    let mut roots = ctx
        .core
        .db
        .call(move |db| db.projects.folders(&project.id))
        .await?;
    if roots.is_empty() {
        roots.push(project.path);
    }
    for root in roots {
        match check_existing_worktree(&root, requested).await {
            Ok((path, _)) => return Ok(Some(ResolvedGitScope { path, root })),
            Err(err) => tracing::debug!(error = %err, root, "not a worktree of this folder"),
        }
    }
    Ok(None)
}

/// The `folder` picked for a session not sent yet, which therefore has no chat.
pub(crate) async fn resolve_folder_scope(
    ctx: &AppCtx,
    project_id: &str,
    chat_id: Option<&str>,
    requested: &str,
) -> Result<ResolvedGitScope, ApiError> {
    if chat_id.is_some() {
        ctx.require_project(project_id).await?;
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "chatId and folder cannot be combined",
        ));
    }
    if requested.is_empty() {
        ctx.require_project(project_id).await?;
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "folder must not be empty",
        ));
    }
    match resolve_working_folder(ctx, project_id, requested).await {
        Ok((project, bound)) => {
            let root = bound.unwrap_or(project.path);
            Ok(ResolvedGitScope {
                path: root.clone(),
                root,
            })
        }
        Err(FolderSelectionError::Project(err)) => Err(err),
        Err(FolderSelectionError::Invalid(reason)) => linked_worktree(ctx, project_id, requested)
            .await?
            .ok_or_else(|| ApiError::new(StatusCode::BAD_REQUEST, reason)),
        Err(FolderSelectionError::Internal(reason)) => {
            Err(ApiError::internal("Failed to resolve project path", reason))
        }
    }
}

async fn resolve_git_scope(
    ctx: &AppCtx,
    project_id: &str,
    chat_id: Option<&str>,
    folder: Option<&str>,
    allow_missing_worktree_root: bool,
) -> Result<ResolvedGitScope, ApiError> {
    if let Some(requested) = folder {
        return resolve_folder_scope(ctx, project_id, chat_id, requested).await;
    }
    match ctx.resolve_scope(project_id, chat_id).await {
        Ok(scope) => Ok(ResolvedGitScope {
            path: scope.path,
            root: scope.project_path,
        }),
        Err(ScopeError::WorktreeMissing(scope)) if allow_missing_worktree_root => {
            Ok(ResolvedGitScope {
                path: scope.project_path.clone(),
                root: scope.project_path,
            })
        }
        Err(ScopeError::Database(err)) => {
            Err(ApiError::internal("Failed to resolve project path", &err))
        }
        Err(_) => Err(ApiError::project_not_found()),
    }
}

/// Where a file, search or LSP route works: the `folder` picked for a session
/// not sent yet, else the chat's own, else the project's.
pub(crate) async fn resolve_work_scope(
    ctx: &AppCtx,
    project_id: &str,
    chat_id: Option<&str>,
    folder: Option<&str>,
) -> Result<ResolvedGitScope, ApiError> {
    if let Some(requested) = folder {
        return resolve_folder_scope(ctx, project_id, chat_id, requested).await;
    }
    let scope = ctx.resolve_scope(project_id, chat_id).await?;
    Ok(ResolvedGitScope {
        path: scope.path,
        root: scope.project_path,
    })
}

/// A file kept from the chat's deleted worktree: the folder it is in now, and its path there.
/// The chat may have moved on to the project's own folder since.
pub(crate) async fn kept_file(
    ctx: &AppCtx,
    project_id: &str,
    chat_id: Option<&str>,
    path: &str,
) -> Option<(ResolvedGitScope, String)> {
    let id = chat_id?.to_owned();
    let chat = ctx.core.db.call(move |db| db.chats.get(&id)).await.ok()??;
    if chat.project_id != project_id {
        return None;
    }
    let kept = crate::own_files::kept_files_dir(&ctx.core.data_dir, &chat.id);
    let noted = noted_worktree(&kept).await;
    let worktrees = [chat.worktree_path.as_deref(), noted.as_deref()];
    let worktrees: Vec<&str> = worktrees.into_iter().flatten().collect();
    let here = match &chat.worktree_path {
        Some(worktree) => worktree.clone(),
        None if noted.is_some() => ctx.effective_path(project_id, chat_id).await?,
        None => return None,
    };
    let path = Path::new(path);
    // An absolute path replaces `here`.
    let copy = path.strip_prefix(&kept).ok();
    if copy.is_none()
        && tokio::fs::try_exists(Path::new(&here).join(path))
            .await
            .unwrap_or(true)
    {
        return None;
    }
    let mut inside = worktrees
        .iter()
        .filter_map(|root| path.strip_prefix(root).ok());
    let inside = match copy.or_else(|| inside.next()) {
        Some(inside) => inside,
        None if path.is_relative() => path,
        None => return None,
    };
    let (kept, inside) = (kept.to_str()?.to_owned(), inside.to_str()?.to_owned());
    mainframe_runtime::fs::resolve_and_validate_path(&kept, &inside).await?;
    let scope = ResolvedGitScope {
        path: kept.clone(),
        root: kept,
    };
    Some((scope, inside))
}

/// [`resolve_work_scope`] for a route that takes both as query params.
pub(crate) async fn resolve_query_scope(
    ctx: &AppCtx,
    project_id: &str,
    query: &HashMap<String, String>,
) -> Result<ResolvedGitScope, ApiError> {
    let param = |key: &str| query.get(key).map(String::as_str);
    resolve_work_scope(ctx, project_id, param("chatId"), param("folder")).await
}

/// [`resolve_work_scope`] for a route that takes both in its JSON body.
pub(crate) async fn resolve_body_scope(
    ctx: &AppCtx,
    project_id: &str,
    body: &Value,
) -> Result<ResolvedGitScope, ApiError> {
    let chat_id = body.get("chatId").and_then(Value::as_str);
    resolve_work_scope(ctx, project_id, chat_id, body_folder(body)?).await
}

/// Effective working directory for working-tree/branch git routes.
pub(crate) async fn resolve_git_path(
    ctx: &AppCtx,
    project_id: &str,
    chat_id: Option<&str>,
    folder: Option<&str>,
) -> Result<String, ApiError> {
    resolve_git_scope(ctx, project_id, chat_id, folder, false)
        .await
        .map(|scope| scope.path)
}

/// Repository root for project-scoped worktree listing and deletion.
pub(crate) async fn resolve_git_root(
    ctx: &AppCtx,
    project_id: &str,
    chat_id: Option<&str>,
    folder: Option<&str>,
) -> Result<String, ApiError> {
    resolve_git_scope(ctx, project_id, chat_id, folder, true)
        .await
        .map(|scope| scope.root)
}

fn body_folder(body: &Value) -> Result<Option<&str>, ApiError> {
    match body.get("folder") {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(value)) => Ok(Some(value.as_str())),
        Some(_) => Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "folder must be a string",
        )),
    }
}

fn merge_folder<'a>(
    query: Option<&'a str>,
    body: Option<&'a str>,
) -> Result<Option<&'a str>, ApiError> {
    match (query, body) {
        (Some(a), Some(b)) if !same_path(a, b) => Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "conflicting folder values",
        )),
        (Some(a), _) => Ok(Some(a)),
        (None, b) => Ok(b),
    }
}

/// Parse the JSON body once so `chatId`/`folder` from either query or body
/// resolve the git target before route-specific schema validation.
pub(crate) async fn resolve_git_body(
    ctx: &AppCtx,
    project_id: &str,
    query: &GitScopeQuery,
    bytes: &[u8],
    use_root: bool,
) -> Result<(String, Value), ApiError> {
    let body: Value = serde_json::from_slice(bytes).unwrap_or(Value::Null);
    let chat_id = query
        .chat_id
        .as_deref()
        .or_else(|| body.get("chatId").and_then(Value::as_str));
    let body_folder = match body_folder(&body) {
        Ok(value) => value,
        Err(err) => {
            ctx.require_project(project_id).await?;
            return Err(err);
        }
    };
    let folder = match merge_folder(query.folder.as_deref(), body_folder) {
        Ok(value) => value,
        Err(err) => {
            ctx.require_project(project_id).await?;
            return Err(err);
        }
    };
    let path = if use_root {
        resolve_git_root(ctx, project_id, chat_id, folder).await?
    } else {
        resolve_git_path(ctx, project_id, chat_id, folder).await?
    };
    Ok((path, body))
}
