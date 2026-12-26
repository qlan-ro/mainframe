//! `POST /api/chats`: a chat carries either a project or the `noProject` flag,
//! and an optional `temporary` flag fixed at creation.

use std::sync::Arc;

use axum::Router;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;
use serde::Deserialize;

use mainframe_types::chat::{NO_PROJECT_ID, NewChat};
use mainframe_types::task_key::is_task_key;

use crate::ctx::AppCtx;
use crate::respond::ok;
use crate::routes::body::RequestJson;
use crate::routes::project_folders::{
    FolderSelectionError, SessionFolders, resolve_session_folders,
};

#[derive(Deserialize)]
struct CreateChatBody {
    #[serde(rename = "projectId")]
    project_id: Option<String>,
    #[serde(rename = "noProject")]
    no_project: Option<bool>,
    #[serde(rename = "adapterId")]
    adapter_id: Option<String>,
    model: Option<String>,
    #[serde(rename = "permissionMode")]
    permission_mode: Option<String>,
    #[serde(rename = "worktreePath")]
    worktree_path: Option<String>,
    #[serde(rename = "branchName")]
    branch_name: Option<String>,
    #[serde(rename = "boundProjectPath")]
    bound_project_path: Option<String>,
    #[serde(rename = "inputFolders", default)]
    input_folders: Vec<String>,
    temporary: Option<bool>,
    #[serde(rename = "taskKey")]
    task_key: Option<String>,
}

/// A validated chat home: either a real project id or the "no
/// project" flag. Replaces a `(bool, Option<String>)` pair so an impossible
/// "neither" or "both" state cannot reach `resolve_project_id` — `validate_shape`
/// is the only place that decides which variant applies.
enum ChatHome {
    Project(String),
    NoProject,
}

/// Create-body shape checks: adapterId required, exactly one of a non-empty
/// projectId or `noProject: true`, worktree fields paired, and never a
/// worktree on a non-project chat. Returns the adapter id and the chat's
/// home on success.
fn validate_shape(b: &CreateChatBody) -> Result<(String, ChatHome), crate::respond::ApiError> {
    let Some(adapter_id) = b.adapter_id.clone().filter(|s| !s.is_empty()) else {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "projectId and adapterId are required",
        ));
    };
    let no_project = b.no_project.unwrap_or(false);
    let project_id = b.project_id.clone().filter(|s| !s.is_empty());
    // Exactly one of a non-empty projectId or noProject: true.
    let home = match (project_id, no_project) {
        (Some(pid), false) => ChatHome::Project(pid),
        (None, true) => ChatHome::NoProject,
        _ => {
            return Err(crate::respond::ApiError::new(
                StatusCode::BAD_REQUEST,
                "exactly one of projectId or noProject is required",
            ));
        }
    };
    if b.worktree_path.is_none() != b.branch_name.is_none() {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "worktreePath and branchName must be provided together",
        ));
    }
    if matches!(home, ChatHome::NoProject) && (b.worktree_path.is_some() || b.branch_name.is_some())
    {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "a non-project chat cannot have a worktree",
        ));
    }
    validate_bound_folder(b, &home)?;
    if !b.task_key.as_deref().is_none_or(is_task_key) {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "taskKey names no task",
        ));
    }
    Ok((adapter_id, home))
}

fn validate_bound_folder(
    b: &CreateChatBody,
    home: &ChatHome,
) -> Result<(), crate::respond::ApiError> {
    let Some(folder) = b.bound_project_path.as_deref() else {
        if b.input_folders.is_empty() {
            return Ok(());
        }
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "inputFolders need a boundProjectPath",
        ));
    };
    if folder.is_empty() {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "boundProjectPath must not be empty",
        ));
    }
    if matches!(home, ChatHome::NoProject) {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "a non-project chat cannot bind a project folder",
        ));
    }
    if b.worktree_path.is_some() {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "boundProjectPath and worktreePath cannot be combined",
        ));
    }
    Ok(())
}

type Home = (String, Option<String>, Vec<String>);

async fn resolve_home(
    ctx: &Arc<AppCtx>,
    home: ChatHome,
    b: &CreateChatBody,
) -> Result<(Home, Option<tokio::sync::OwnedMutexGuard<()>>), crate::respond::ApiError> {
    let pid = match home {
        ChatHome::NoProject => return Ok(((NO_PROJECT_ID.to_string(), None, Vec::new()), None)),
        ChatHome::Project(pid) => pid,
    };
    let Some(folder) = b.bound_project_path.as_deref() else {
        let project = ctx.require_project(&pid).await?;
        return Ok(((project.id, None, Vec::new()), None));
    };
    let guard = ctx.chat.chat_manager.lock_project_folders(&pid).await;
    let SessionFolders {
        project,
        bound,
        inputs,
    } = resolve_session_folders(ctx, &pid, folder, &b.input_folders)
        .await
        .map_err(folder_api_error)?;
    Ok(((project.id, bound, inputs), Some(guard)))
}

fn folder_api_error(error: FolderSelectionError) -> crate::respond::ApiError {
    match error {
        FolderSelectionError::Project(err) => err,
        FolderSelectionError::Invalid(msg) => {
            crate::respond::ApiError::new(StatusCode::BAD_REQUEST, msg)
        }
        FolderSelectionError::Internal(msg) => {
            crate::respond::ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, msg)
        }
    }
}

async fn create(
    State(ctx): State<Arc<AppCtx>>,
    body: RequestJson<CreateChatBody>,
) -> Result<Response, crate::respond::ApiError> {
    let b = body.0?;
    let (adapter_id, home) = validate_shape(&b)?;
    let ((resolved_project_id, bound_project_path, input_folders), _folder_guard) =
        resolve_home(&ctx, home, &b).await?;

    let cm = &ctx.chat.chat_manager;
    let chat = cm
        .create_chat_with_defaults(
            NewChat {
                project_id: resolved_project_id,
                adapter_id,
                model: b.model,
                permission_mode: b.permission_mode,
                automation_run_id: None,
                temporary: b.temporary.unwrap_or(false),
                scratch_root: None,
                scratch_path: None,
                bound_project_path,
                input_folders,
                task_key: b.task_key,
            },
            b.worktree_path.as_deref(),
            b.branch_name.as_deref(),
        )
        .await
        .map_err(|error| crate::respond::ApiError::from_domain(&error))?;
    Ok(ok(chat))
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/chats", post(create))
}
