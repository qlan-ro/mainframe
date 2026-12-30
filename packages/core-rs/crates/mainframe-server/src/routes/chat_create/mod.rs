//! `POST /api/chats`: a chat carries either a project or the `noProject` flag,
//! and an optional `temporary` flag fixed at creation.

use std::sync::Arc;

use axum::Router;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;
use serde::Deserialize;

use mainframe_chat::lifecycle_manager::LifecycleError;
use mainframe_types::chat::{Chat, NO_PROJECT_ID, NewChat};
use mainframe_types::ids::is_request_id;
use mainframe_types::seam_error::SeamError;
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
    #[serde(rename = "requestId")]
    request_id: Option<String>,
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
            "a session without a project cannot have a worktree",
        ));
    }
    validate_bound_folder(b, &home)?;
    if !b.task_key.as_deref().is_none_or(is_task_key) {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "taskKey names no task",
        ));
    }
    if !b.request_id.as_deref().is_none_or(is_request_id) {
        return Err(crate::respond::ApiError::new(
            StatusCode::BAD_REQUEST,
            "requestId must have 1 to 128 characters",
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
            "a session without a project cannot use a project folder",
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

    let chat = create_once(
        &ctx,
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
            request_id: b.request_id,
            ..NewChat::default()
        },
        b.worktree_path.as_deref(),
        b.branch_name.as_deref(),
    )
    .await
    .map_err(|error| crate::respond::ApiError::from_domain(&error))?;
    Ok(ok(chat))
}

/// Creates the chat, or returns the one an earlier request with the same id
/// made. A repeat waits for a request that still runs.
pub(crate) async fn create_once(
    ctx: &AppCtx,
    new_chat: NewChat,
    worktree_path: Option<&str>,
    branch_name: Option<&str>,
) -> Result<Chat, LifecycleError> {
    let manager = &ctx.chat.chat_manager;
    let mut _running = None;
    if let Some(id) = new_chat.request_id.clone() {
        _running = Some(manager.lock_project_folders(&format!("request:{id}")).await);
        let made = ctx.core.db.call(move |db| db.chats.requested(&id)).await;
        if let Some(chat) = made.map_err(SeamError::new)? {
            return Ok(chat);
        }
    }
    manager
        .create_chat_with_defaults(new_chat, worktree_path, branch_name)
        .await
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/chats", post(create))
}
