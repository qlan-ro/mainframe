use std::sync::Arc;

use mainframe_acp::{ResumePort, rpc};
use mainframe_types::acp::extensions::{
    HistoryAroundParams, HistoryPageParams, HistorySearchParams, HistoryTrimParams,
};
use mainframe_types::acp::jsonrpc::{JsonRpcRequest, JsonRpcResponse};
use serde::de::DeserializeOwned;
use tracing::error;

use super::super::facade_conn::FacadeConnection;
use crate::acp_ws::hub::PageRebase;
use crate::ctx::AppCtx;
use mainframe_acp::history_page::{PreparedPage, prepare, prepare_chat};
use mainframe_acp::history_window::tail_from;

#[path = "history_rows.rs"]
mod rows;
#[path = "subagent_history.rs"]
mod subagent_history;

pub(super) fn start(
    request: JsonRpcRequest,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
    port: Arc<dyn ResumePort>,
) {
    if !connection.is_negotiated() {
        connection.send_json(&rpc::error_response(
            request.id,
            mainframe_acp::initialize_required(),
        ));
        return;
    }
    if matches!(
        request.method.as_str(),
        "_mainframe.dev/history_page" | "_mainframe.dev/history_trim"
    ) && !connection.is_windowed_history_opted_in()
    {
        connection.send_json(&rpc::error_response(
            request.id,
            rpc::method_not_found(&request.method),
        ));
        return;
    }
    let wait = super::params_session_id(request.params.as_ref())
        .map(|id| connection.enqueue_prompt_lock(&id));
    let ctx = Arc::clone(ctx);
    let connection = Arc::clone(connection);
    tokio::spawn(async move {
        let _guard = match wait {
            Some(wait) => Some(wait.guard().await),
            None => None,
        };
        if request
            .method
            .starts_with("_mainframe.dev/subagent_history_")
        {
            subagent_history::handle(request, &ctx, &connection).await;
        } else if request.method == "_mainframe.dev/history_search" {
            search(request, &connection, port.as_ref()).await;
        } else if request.method == "_mainframe.dev/history_trim" {
            trim(request, &ctx, &connection);
        } else if request.method == "_mainframe.dev/history_around" {
            around(request, &ctx, &connection, port.as_ref()).await;
        } else {
            page(request, &ctx, &connection, port).await;
        }
    });
}

fn parse<T: DeserializeOwned>(request: &JsonRpcRequest) -> Result<T, JsonRpcResponse> {
    serde_json::from_value(request.params.clone().unwrap_or(serde_json::Value::Null)).map_err(
        |err| rpc::error_response(request.id.clone(), rpc::invalid_params(&err.to_string())),
    )
}

async fn search(request: JsonRpcRequest, connection: &FacadeConnection, port: &dyn ResumePort) {
    let params: HistorySearchParams = match parse(&request) {
        Ok(params) => params,
        Err(error) => {
            connection.send_json(&error);
            return;
        }
    };
    // A scan encodes every container, so it runs on a copy off the cache
    // lock; the lock is shared by every chat's live emissions.
    let chat_id = params.session_id.clone();
    let snapshot = port.resume_snapshot(&chat_id).await;
    let turn_rows = connection.is_turn_rows_opted_in();
    let result = tokio::task::spawn_blocking(move || {
        mainframe_acp::history_search::search_with(&snapshot.messages, &params.query, turn_rows)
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

async fn around(
    request: JsonRpcRequest,
    ctx: &AppCtx,
    connection: &FacadeConnection,
    port: &dyn ResumePort,
) {
    let params: HistoryAroundParams = match parse(&request) {
        Ok(params) => params,
        Err(error) => {
            connection.send_json(&error);
            return;
        }
    };
    let options = rows::page_options(connection);
    let mut result = mainframe_acp::history_around::around_chat(port, &params, options).await;
    if let Some(result) = result.as_mut() {
        rows::pack_around(&ctx.chat.facade_hub, &params.session_id, result, options);
    }
    let frames = result
        .as_mut()
        .map(|result| std::mem::take(&mut result.frames))
        .unwrap_or_default();
    reply(
        connection,
        request.id,
        Reply {
            chat_id: &params.session_id,
            what: "history around",
            result,
            frames,
            // The panic text is logged where it is caught, in `with_messages`.
            detail: None,
        },
    );
}

struct Reply<'a, T> {
    chat_id: &'a str,
    what: &'a str,
    result: Option<T>,
    /// Binary frames for a result that says `batchFrames`.
    frames: Vec<mainframe_types::acp::extensions::BatchFrame>,
    detail: Option<String>,
}

fn reply<T: serde::Serialize>(
    connection: &FacadeConnection,
    id: Option<mainframe_types::acp::jsonrpc::RequestId>,
    reply: Reply<'_, T>,
) {
    let result = match reply.result {
        Some(result) => serde_json::json!(result),
        None => {
            error!(
                chat_id = reply.chat_id,
                what = reply.what,
                error = reply
                    .detail
                    .as_deref()
                    .unwrap_or("reader produced no result"),
                "history request failed"
            );
            connection.send_json(&rpc::error_response(
                id,
                rpc::internal_error(&format!("{} failed", reply.what)),
            ));
            return;
        }
    };
    connection.send_result(id, result, reply.frames);
}

/// A page, and with `rebase` the transcript's tail from the page's floor, read
/// from the same list: what a stream still counting a partial list is rebased
/// onto before the page lands (`FacadeHub::finish_history_page`).
type Computed = (PreparedPage, Option<Vec<Vec<mainframe_acp::EncodedItem>>>);

/// A bounded page borrows the list under the cache lock. A load-through page
/// (`untilItemId`) or one that must seed the revision log first is unbounded,
/// so it works on a copy off the lock.
async fn compute_page(
    port: Arc<dyn ResumePort>,
    hub: Arc<crate::acp_ws::hub::FacadeHub>,
    params: HistoryPageParams,
    options: mainframe_acp::history_page::PageOptions,
    rebase: bool,
) -> Option<Computed> {
    if params.until_item_id.is_none() && !hub.history_seed_pending(&params.session_id) {
        let mut tail = None;
        let page = prepare_chat(port.as_ref(), &params, options, |messages| {
            hub.seed_history_snapshot(&params.session_id, messages);
            tail = rebase_tail(rebase, messages, &params.before);
        })
        .await?;
        return Some((page, tail));
    }
    let snapshot = port.resume_snapshot(&params.session_id).await;
    tokio::task::spawn_blocking(move || {
        hub.seed_history_snapshot(&params.session_id, &snapshot.messages);
        let tail = rebase_tail(rebase, &snapshot.messages, &params.before);
        (prepare(&snapshot.messages, &params, options), tail)
    })
    .await
    .ok()
}

fn rebase_tail(
    rebase: bool,
    messages: &[mainframe_types::display::DisplayMessage],
    before: &str,
) -> Option<Vec<Vec<mainframe_acp::EncodedItem>>> {
    rebase.then(|| tail_from(messages, before)).flatten()
}

/// The client cut its window back to the newest page: raise the floor so its next page request,
/// `before` the new floor, is accepted.
fn trim(request: JsonRpcRequest, ctx: &AppCtx, connection: &FacadeConnection) {
    let params: HistoryTrimParams = match parse(&request) {
        Ok(params) => params,
        Err(error) => {
            connection.send_json(&error);
            return;
        }
    };
    let hub = &ctx.chat.facade_hub;
    match hub.raise_history_floor(connection, &params.session_id, &params.floor_item_id) {
        Some(history) => connection.send_json(&rpc::success_response(
            request.id,
            serde_json::json!(mainframe_types::acp::extensions::HistoryPageResult {
                history,
                ..Default::default()
            }),
        )),
        None => hub.stale_history_page(connection, &params.session_id, request.id),
    }
}

async fn page(
    request: JsonRpcRequest,
    ctx: &AppCtx,
    connection: &FacadeConnection,
    port: Arc<dyn ResumePort>,
) {
    let params: HistoryPageParams = match parse(&request) {
        Ok(params) => params,
        Err(error) => {
            connection.send_json(&error);
            return;
        }
    };
    let hub = &ctx.chat.facade_hub;
    let Some(stream) = hub.begin_history_page(connection, &params.session_id, &params.before)
    else {
        hub.stale_history_page(connection, &params.session_id, request.id);
        return;
    };
    let chat_id = params.session_id.clone();
    let options = rows::page_options(connection);
    let hub_for_work = Arc::clone(&ctx.chat.facade_hub);
    let rebase = stream.rebase_pending();
    let reader = Arc::clone(&port);
    let result = tokio::spawn(compute_page(port, hub_for_work, params, options, rebase)).await;
    match result {
        Ok(Some((mut page, tail))) => {
            rows::pack_page(hub, &chat_id, &mut page.result, options);
            let rebase = tail.map(|tail| PageRebase::read(tail, reader.as_ref(), &chat_id));
            hub.finish_history_page(connection, &chat_id, request.id, stream, rebase, page);
        }
        other => {
            error!(chat_id, error = ?other.err(), "history page failed");
            connection.forget_chat(&chat_id);
            connection.send_json(&rpc::error_response(
                request.id,
                rpc::internal_error("history page failed"),
            ));
            connection.send_json(&mainframe_acp::resync_notification(&chat_id));
        }
    }
}

#[cfg(test)]
#[path = "history_binary_tests.rs"]
mod binary_tests;
#[cfg(test)]
#[path = "history_rows_tests.rs"]
mod rows_tests;
#[cfg(test)]
#[path = "history_tests.rs"]
mod tests;
