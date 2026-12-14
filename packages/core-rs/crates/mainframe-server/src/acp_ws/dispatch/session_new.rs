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
use mainframe_types::chat::{NO_PROJECT_ID, NewChat};
use serde_json::{Value, json};

use crate::ctx::AppCtx;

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
    let home = resolve_home(ctx, &request.cwd, &meta).await?;
    let (worktree_path, branch_name) = home.worktree.clone().unzip();
    let new_chat = NewChat {
        project_id: home.project_id.clone(),
        adapter_id: connection.profile.clone(),
        model: meta.model,
        permission_mode: meta.permission_mode,
        automation_run_id: None,
        temporary: meta.temporary.unwrap_or(false),
        scratch_root: None,
    };
    let chat = ctx
        .chat
        .chat_manager
        .create_chat_with_defaults(new_chat, worktree_path.as_deref(), branch_name.as_deref())
        .await
        .map_err(|error| creation_error(&error))?;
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
    serde_json::from_value(namespace.clone()).map_err(|err| invalid(&err.to_string()))
}

async fn resolve_home(
    ctx: &AppCtx,
    cwd: &str,
    meta: &NewSessionMeta,
) -> Result<Home, JsonRpcErrorObject> {
    let worktree = match (&meta.worktree_path, &meta.branch_name) {
        (Some(path), Some(branch)) => Some((path.clone(), branch.clone())),
        (None, None) => None,
        _ => return Err(invalid("worktreePath and branchName go together")),
    };
    if meta.no_project == Some(true) {
        return scratch_home(ctx, cwd, meta, worktree.is_some());
    }
    let project_id = match &meta.project_id {
        Some(id) => project_at(ctx, id, cwd, worktree.as_ref()).await?,
        None if worktree.is_some() => return Err(invalid("a worktree needs its projectId")),
        None => project_rooted_at(ctx, cwd).await?,
    };
    Ok(Home {
        project_id,
        worktree,
    })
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
        worktree: None,
    })
}

/// The named project, when `cwd` is its root or the worktree being opened.
async fn project_at(
    ctx: &AppCtx,
    project_id: &str,
    cwd: &str,
    worktree: Option<&(String, String)>,
) -> Result<String, JsonRpcErrorObject> {
    let project = ctx
        .require_project(project_id)
        .await
        .map_err(|_| invalid("unknown projectId"))?;
    let expected = worktree.map_or(project.path.as_str(), |(path, _)| path.as_str());
    if !same_path(cwd, expected) {
        return Err(invalid("cwd is not the project's root or worktree"));
    }
    Ok(project.id)
}

/// The one registered project whose root is `cwd`.
async fn project_rooted_at(ctx: &AppCtx, cwd: &str) -> Result<String, JsonRpcErrorObject> {
    let projects = ctx
        .core
        .db
        .call(|db| db.projects.list())
        .await
        .map_err(|_| rpc::internal_error("project lookup failed"))?;
    let mut matches = projects
        .into_iter()
        .filter(|project| same_path(&project.path, cwd));
    match (matches.next(), matches.next()) {
        (Some(project), None) => Ok(project.id),
        (None, _) => Err(invalid("no project is registered at cwd")),
        (Some(_), Some(_)) => Err(invalid(
            "several projects share cwd; name one in _meta[\"_mainframe.dev\"].projectId",
        )),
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
