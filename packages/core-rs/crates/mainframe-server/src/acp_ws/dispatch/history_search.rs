//! `_mainframe.dev/history_search`: a scan of the whole transcript.

use mainframe_acp::history_search::{SearchOptions, search_with};
use mainframe_acp::{ResumePort, rpc};
use mainframe_types::acp::extensions::HistorySearchParams;
use mainframe_types::acp::jsonrpc::JsonRpcRequest;

use super::super::super::facade_conn::FacadeConnection;
use super::{Reply, parse, reply};
use crate::ctx::AppCtx;

pub(super) async fn search(
    request: JsonRpcRequest,
    ctx: &AppCtx,
    connection: &FacadeConnection,
    port: &dyn ResumePort,
) {
    let params: HistorySearchParams = match parse(&request) {
        Ok(params) => params,
        Err(error) => {
            connection.send_json(&error);
            return;
        }
    };
    let session_id = &params.session_id;
    if let Err(error) = super::super::session_scope::profile_chat(ctx, connection, session_id).await
    {
        connection.send_json(&rpc::error_response(request.id, error));
        return;
    }
    // A scan encodes every container, so it runs on a copy off the cache
    // lock; the lock is shared by every chat's live emissions.
    let chat_id = params.session_id.clone();
    let snapshot = port.resume_snapshot(&chat_id).await;
    let turn_rows = connection.is_turn_rows_opted_in();
    let floor = ctx.chat.facade_hub.history_floor(connection, &chat_id);
    let result = tokio::task::spawn_blocking(move || {
        let options = SearchOptions {
            turn_rows,
            floor: floor.as_deref(),
        };
        search_with(&snapshot.messages, &params.query, &options)
    })
    .await;
    let (result, detail) = match result {
        Ok(result) => (Some(result), None),
        Err(err) => (None, Some(err.to_string())),
    };
    reply(
        connection,
        request.id,
        Reply {
            chat_id: &chat_id,
            what: "history search",
            result,
            frames: Vec::new(),
            detail,
        },
    );
}
