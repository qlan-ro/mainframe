//! `session/set_title`: renames any session this connection's profile can
//! list, active here or not. The stored title reaches every connection holding
//! the session as a `session_info_update`, the caller's own before its reply.

use std::sync::Arc;

use mainframe_acp::rpc;
use mainframe_chat::chat_manager::RenameError;
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest};
use mainframe_types::acp::session::{SetSessionTitleRequest, SetSessionTitleResponse};
use serde_json::Value;

use crate::ctx::AppCtx;

use super::super::facade_conn::FacadeConnection;
use super::session_scope::profile_chat;

pub(super) fn start_set_title(
    request: JsonRpcRequest,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) {
    let (ctx, connection) = (Arc::clone(ctx), Arc::clone(connection));
    tokio::spawn(async move {
        let response = match set_title(request.params, &ctx, &connection).await {
            Ok(result) => rpc::success_response(request.id, result),
            Err(error) => rpc::error_response(request.id, error),
        };
        connection.send_json(&response);
    });
}

async fn set_title(
    params: Option<Value>,
    ctx: &AppCtx,
    connection: &FacadeConnection,
) -> Result<Value, JsonRpcErrorObject> {
    let request: SetSessionTitleRequest = params
        .and_then(|params| serde_json::from_value(params).ok())
        .ok_or_else(|| rpc::invalid_params("session/set_title requires a sessionId and a title"))?;
    let session_id = request.session_id.as_str();
    profile_chat(ctx, connection, session_id).await?;
    let title = match ctx
        .chat
        .chat_manager
        .rename_chat(session_id, &request.title)
    {
        Ok(title) => title,
        Err(RenameError::Blank) => return Err(rpc::invalid_params("title must not be blank")),
        Err(RenameError::NotFound(_)) => return Err(rpc::session_not_found(session_id)),
        Err(RenameError::Storage(error)) => {
            tracing::warn!(session_id, %error, "session/set_title could not store the title");
            return Err(rpc::internal_error("title could not be stored"));
        }
    };
    ctx.chat.facade_hub.flush_connection(connection);
    serde_json::to_value(SetSessionTitleResponse { title, meta: None })
        .map_err(|_| rpc::internal_error("title could not be encoded"))
}
