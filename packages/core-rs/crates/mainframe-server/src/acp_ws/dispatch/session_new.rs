//! `session/new`: create a chat for this connection's adapter in the project,
//! worktree or scratch directory the request names, then make it active on
//! the connection before the reply goes out. Never guesses between projects
//! that share a root.

use std::sync::Arc;

use mainframe_acp::rpc;
use mainframe_acp::session_setup::{check_setup, same_path};
use mainframe_types::acp::extensions::{
    MAINFRAME_META_NAMESPACE, NewSessionMeta, SessionSetupMeta,
};
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest};
use mainframe_types::acp::session::{NewSessionRequest, NewSessionResponse};
use mainframe_types::chat::{NO_PROJECT_ID, NewChat, ProjectKind};
use mainframe_types::ids::is_request_id;
use mainframe_types::task_key::is_task_key;
use serde_json::{Value, json};
use tokio::sync::OwnedMutexGuard;

use crate::ctx::AppCtx;
use crate::routes::chat_create::create_once;
use crate::routes::project_folders::{
    FolderSelectionError, SessionFolders, resolve_session_folders,
};

use super::super::facade_conn::FacadeConnection;
use super::super::session_commands::{self, CommandsGuard, setup_commands};
use super::super::session_config::{self, SetupGuard, setup_options};

/// Runs off the socket loop: creating a chat writes the database and may
/// read adapter defaults.
pub(super) fn start_new(
    request: JsonRpcRequest,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) {
    let (ctx, connection) = (Arc::clone(ctx), Arc::clone(connection));
    tokio::spawn(async move {
        let (response, _setup_locks) = match create(request.params, &ctx, &connection).await {
            Ok((result, lock)) => (rpc::success_response(request.id, result), Some(lock)),
            Err(error) => (rpc::error_response(request.id, error), None),
        };
        connection.send_json(&response);
    });
}

/// Where the chat will live.
struct Home {
    project_id: String,
    bound_project_path: Option<String>,
    input_folders: Vec<String>,
    worktree: Option<(String, String)>,
}

async fn create(
    params: Option<Value>,
    ctx: &Arc<AppCtx>,
    connection: &FacadeConnection,
) -> Result<(Value, (SetupGuard, CommandsGuard)), JsonRpcErrorObject> {
    let params = params.ok_or_else(|| invalid("session/new requires params"))?;
    let request: NewSessionRequest =
        serde_json::from_value(params).map_err(|err| invalid(&err.to_string()))?;
    check_setup(
        &request.cwd,
        request.mcp_servers.as_deref(),
        request.system_prompt.as_ref(),
    )?;
    let meta = new_session_meta(request.meta.as_ref())?;
    let (home, folder_guard) = resolve_home(ctx, &request.cwd, &meta).await?;
    let (worktree_path, branch_name) = home.worktree.clone().unzip();
    let new_chat = NewChat {
        project_id: home.project_id.clone(),
        adapter_id: connection.profile.clone(),
        model: meta.model,
        permission_mode: meta.permission_mode,
        temporary: meta.temporary.unwrap_or(false),
        bound_project_path: home.bound_project_path,
        input_folders: home.input_folders,
        task_key: meta.task_key,
        request_id: meta.request_id,
        ..Default::default()
    };
    let (path, branch) = (worktree_path.as_deref(), branch_name.as_deref());
    let chat = create_once(ctx, new_chat, path, branch)
        .await
        .map_err(|error| creation_error(&error))?;
    drop(folder_guard);
    let (config_options, config_lock) = setup_options(ctx, connection, &chat.id).await;
    let (commands, commands_lock) = setup_commands(ctx, &chat.id).await;
    crate::chat_viewers::attach_facade(ctx, connection, &chat.id);
    connection.activate(&chat.id);
    let setup = SessionSetupMeta {
        project_id: home.project_id,
        cwd: chat.scratch_path.clone(),
    };
    let response = NewSessionResponse {
        session_id: chat.id,
        config_options: None,
        available_commands: None,
        meta: Some(json!({ MAINFRAME_META_NAMESPACE: setup })),
    };
    let mut reply =
        serde_json::to_value(response).map_err(|_| rpc::internal_error("session/new reply"))?;
    session_config::inject(&mut reply, &config_options);
    session_commands::inject(&mut reply, &commands);
    Ok((reply, (config_lock, commands_lock)))
}

fn new_session_meta(meta: Option<&Value>) -> Result<NewSessionMeta, JsonRpcErrorObject> {
    let Some(namespace) = meta.and_then(|meta| meta.get(MAINFRAME_META_NAMESPACE)) else {
        return Ok(NewSessionMeta::default());
    };
    let meta: NewSessionMeta =
        serde_json::from_value(namespace.clone()).map_err(|err| invalid(&err.to_string()))?;
    if !meta.task_key.as_deref().is_none_or(is_task_key) {
        return Err(invalid("taskKey names no task"));
    }
    if !meta.request_id.as_deref().is_none_or(is_request_id) {
        return Err(invalid("requestId must have 1 to 128 characters"));
    }
    Ok(meta)
}

async fn resolve_home(
    ctx: &AppCtx,
    cwd: &str,
    meta: &NewSessionMeta,
) -> Result<(Home, Option<OwnedMutexGuard<()>>), JsonRpcErrorObject> {
    let worktree = match (&meta.worktree_path, &meta.branch_name) {
        (Some(path), Some(branch)) => Some((path.clone(), branch.clone())),
        (None, None) => None,
        _ => return Err(invalid("worktreePath and branchName go together")),
    };
    let unplaced =
        meta.project_id.is_none() || (worktree.is_some() && meta.bound_project_path.is_none());
    if !meta.input_folders.is_empty() && unplaced {
        return Err(invalid(
            "inputFolders need a projectId, and with a worktree its boundProjectPath",
        ));
    }
    if meta.bound_project_path.is_some() && worktree.is_none() {
        return Err(invalid("boundProjectPath needs a worktree"));
    }
    if meta.no_project == Some(true) {
        return Ok((scratch_home(ctx, cwd, meta, worktree.is_some())?, None));
    }
    match &meta.project_id {
        Some(id) => {
            let folder = meta.bound_project_path.as_deref();
            project_at(ctx, id, cwd, worktree, folder, &meta.input_folders).await
        }
        None if worktree.is_some() => Err(invalid("a worktree needs its projectId")),
        None => project_rooted_at(ctx, cwd).await,
    }
}

fn scratch_home(
    ctx: &AppCtx,
    cwd: &str,
    meta: &NewSessionMeta,
    has_worktree: bool,
) -> Result<Home, JsonRpcErrorObject> {
    if meta.project_id.is_some() || has_worktree {
        return Err(invalid("a noProject session takes no project or worktree"));
    }
    let root = ctx.core.data_dir.join("scratch");
    if !same_path(cwd, &root.to_string_lossy()) {
        return Err(invalid(
            "a noProject session's cwd must be the scratch root",
        ));
    }
    Ok(Home {
        project_id: NO_PROJECT_ID.to_string(),
        bound_project_path: None,
        input_folders: Vec::new(),
        worktree: None,
    })
}

/// The named project, when `cwd` is its root, one of its linked folders, or
/// the worktree being opened, which then belongs to `worktree_folder`.
async fn project_at(
    ctx: &AppCtx,
    project_id: &str,
    cwd: &str,
    worktree: Option<(String, String)>,
    worktree_folder: Option<&str>,
    inputs: &[String],
) -> Result<(Home, Option<OwnedMutexGuard<()>>), JsonRpcErrorObject> {
    if let Some((wt_path, _)) = &worktree
        && !same_path(cwd, wt_path)
    {
        return Err(invalid("cwd is not the project's root or worktree"));
    }
    let folder = match &worktree {
        Some(_) => worktree_folder,
        None => Some(cwd),
    };
    let Some(folder) = folder else {
        let project = ctx
            .require_project(project_id)
            .await
            .map_err(|_| invalid("unknown projectId"))?;
        return Ok((
            Home {
                project_id: project.id,
                bound_project_path: None,
                input_folders: Vec::new(),
                worktree,
            },
            None,
        ));
    };
    let guard = ctx.chat.chat_manager.lock_project_folders(project_id).await;
    let SessionFolders {
        project,
        bound,
        inputs,
    } = resolve_session_folders(ctx, project_id, folder, inputs)
        .await
        .map_err(folder_selection_rpc_error)?;
    Ok((
        Home {
            project_id: project.id,
            bound_project_path: bound,
            input_folders: inputs,
            worktree,
        },
        Some(guard),
    ))
}

/// The one registered project whose root is `cwd`.
async fn project_rooted_at(
    ctx: &AppCtx,
    cwd: &str,
) -> Result<(Home, Option<OwnedMutexGuard<()>>), JsonRpcErrorObject> {
    let projects = ctx
        .core
        .db
        .call(|db| db.projects.list())
        .await
        .map_err(|_| rpc::internal_error("project lookup failed"))?;
    let mut matches = projects
        .into_iter()
        .filter(|project| same_path(&project.path, cwd));
    let project = match (matches.next(), matches.next()) {
        (Some(project), None) => project,
        (None, _) => return Err(invalid("no project is registered at cwd")),
        (Some(_), Some(_)) => {
            return Err(invalid(
                "several projects share cwd; name one in _meta[\"_mainframe.dev\"].projectId",
            ));
        }
    };
    if project.kind == ProjectKind::Named {
        return project_at(ctx, &project.id, cwd, None, None, &[]).await;
    }
    Ok((
        Home {
            project_id: project.id,
            bound_project_path: None,
            input_folders: Vec::new(),
            worktree: None,
        },
        None,
    ))
}

fn folder_selection_rpc_error(error: FolderSelectionError) -> JsonRpcErrorObject {
    match error {
        FolderSelectionError::Project(_) => invalid("unknown projectId"),
        FolderSelectionError::Invalid(reason) => invalid(&reason),
        FolderSelectionError::Internal(reason) => {
            tracing::warn!(%reason, "session/new folder lookup failed");
            rpc::internal_error("project lookup failed")
        }
    }
}

fn creation_error(error: &mainframe_chat::lifecycle_manager::LifecycleError) -> JsonRpcErrorObject {
    let status = crate::respond::ApiError::from_domain(error).status();
    if status.is_client_error() {
        rpc::invalid_params(&error.to_string())
    } else {
        tracing::warn!(%error, "session/new could not create its chat");
        rpc::internal_error("session could not be created")
    }
}

fn invalid(reason: &str) -> JsonRpcErrorObject {
    rpc::invalid_params(reason)
}
