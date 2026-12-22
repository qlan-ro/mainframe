//! Which chats a connection may open as ACP sessions, and the working
//! directory each one reports. A connection serves one adapter profile, so a
//! chat of another adapter is as unknown to it as a missing one.

use mainframe_acp::rpc;
use mainframe_acp::session_setup::{check_setup, same_path};
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest};
use mainframe_types::acp::session::ResumeSessionRequest;
use mainframe_types::chat::Chat;

use crate::ctx::AppCtx;

use super::super::facade_conn::FacadeConnection;

/// The working directory ACP reports for `chat` and checks a resume against:
/// its worktree, else its scratch directory, else its project's root.
pub(super) async fn chat_cwd(ctx: &AppCtx, chat: &Chat) -> Option<String> {
    let project_path = if chat.no_project {
        None
    } else {
        ctx.require_project(&chat.project_id)
            .await
            .ok()
            .map(|project| project.path)
    };
    mainframe_chat::chat_cwd::chat_cwd(
        chat.worktree_path.as_deref(),
        chat.scratch_path.as_deref(),
        project_path,
    )
}

/// The chat `session_id` names, when this connection's profile owns it.
pub(super) async fn profile_chat(
    ctx: &AppCtx,
    connection: &FacadeConnection,
    session_id: &str,
) -> Result<Chat, JsonRpcErrorObject> {
    let id = session_id.to_string();
    match ctx.core.db.call(move |db| db.chats.get(&id)).await {
        Ok(Some(chat)) if chat.adapter_id == connection.profile => Ok(chat),
        Ok(_) => Err(rpc::session_not_found(session_id)),
        Err(error) => {
            tracing::warn!(%error, "session lookup failed");
            Err(rpc::internal_error("session lookup failed"))
        }
    }
}

/// Everything a `session/resume` must pass before it claims a stream, so a
/// refused one never sends a replay or touches an active session.
pub(super) async fn check_resume(
    ctx: &AppCtx,
    connection: &FacadeConnection,
    request: &JsonRpcRequest,
) -> Result<(), JsonRpcErrorObject> {
    let params = request
        .params
        .clone()
        .ok_or_else(|| rpc::invalid_params("session/resume requires params"))?;
    let resume: ResumeSessionRequest =
        serde_json::from_value(params).map_err(|err| rpc::invalid_params(&err.to_string()))?;
    check_setup(
        &resume.cwd,
        resume.mcp_servers.as_deref(),
        resume.system_prompt.as_ref(),
    )?;
    mainframe_acp::resume::parse_replay_from(
        resume.replay_from.as_ref(),
        connection.is_revision_cursors_opted_in(),
    )?;
    let chat = profile_chat(ctx, connection, &resume.session_id).await?;
    let cwd = chat_cwd(ctx, &chat).await;
    if !cwd.is_some_and(|cwd| same_path(&cwd, &resume.cwd)) {
        return Err(rpc::invalid_params(
            "cwd does not match the session's working directory",
        ));
    }
    Ok(())
}
