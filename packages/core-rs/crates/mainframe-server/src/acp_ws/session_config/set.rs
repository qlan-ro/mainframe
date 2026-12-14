//! `session/set_config_option`. The request is checked against the options
//! the session advertises right now, applied, and answered with the full
//! refreshed list; every connection where the session is active gets the
//! same list as a `config_option_update`, the requester's before its reply.

use std::sync::Arc;

use mainframe_acp::rpc;
use mainframe_acp::session_config::resolve_choice;
use mainframe_types::acp::config::{
    SessionConfigOption, SetConfigOptionRequest, config_options_value,
};
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest};

use super::super::facade_conn::FacadeConnection;
use super::apply::apply_choice;
use super::feed::{publish, queue_lock};
use super::snapshot::current_options;
use crate::ctx::AppCtx;

/// Checked on the socket loop, so an inactive session is refused before any
/// work and two changes from one client apply in the order they arrived.
pub(in crate::acp_ws) fn start_set(
    request: JsonRpcRequest,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) {
    let set = match SetConfigOptionRequest::parse(request.params.as_ref()) {
        Ok(set) => set,
        Err(reason) => {
            let error = rpc::invalid_params(&reason.to_string());
            connection.send_json(&rpc::error_response(request.id, error));
            return;
        }
    };
    if !connection.is_active(&set.session_id) {
        let error = rpc::session_not_found(&set.session_id);
        connection.send_json(&rpc::error_response(request.id, error));
        return;
    }
    let wait = queue_lock(&set.session_id);
    let (ctx, connection) = (Arc::clone(ctx), Arc::clone(connection));
    tokio::spawn(async move {
        let _guard = wait.guard().await;
        let reply = match apply_set(&ctx, &set).await {
            Ok(options) => {
                publish(&ctx, &set.session_id, &options);
                rpc::success_response(request.id, config_options_value(&options))
            }
            Err(error) => rpc::error_response(request.id, error),
        };
        connection.send_json(&reply);
    });
}

async fn apply_set(
    ctx: &AppCtx,
    set: &SetConfigOptionRequest,
) -> Result<Vec<SessionConfigOption>, JsonRpcErrorObject> {
    let gone = || rpc::session_not_found(&set.session_id);
    let options = current_options(ctx, &set.session_id)
        .await
        .ok_or_else(gone)?;
    let choice = resolve_choice(&options, &set.config_id, &set.value)
        .map_err(|reason| rpc::invalid_params(&reason.to_string()))?;
    apply_choice(ctx, &set.session_id, choice).await?;
    current_options(ctx, &set.session_id).await.ok_or_else(gone)
}
