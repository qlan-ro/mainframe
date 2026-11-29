use super::*;
use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, PromptSendMeta};
use mainframe_types::acp::jsonrpc::RequestId;
use tracing::error;

/// The session methods run off the socket-loop task:
/// a cold-chat start's adapter spawn can take seconds, and inlining it would
/// stall every other frame on this connection — heartbeats, a call for a
/// different chat, another chat's `session/update`.
///
/// Both take the SAME per-session lock, so calls for one session run in
/// arrival order: concurrent prompts serialize because queue position
/// depends on enqueue order, and a cancel cannot overtake the prompt it
/// means to stop — inline, it reached `interrupt_chat` while the cold start
/// was still inside `spawn()`, interrupting a turn that had not begun.
pub(super) fn spawn_session_method(
    frame: InboundFrame,
    session_id: Option<String>,
    daemon: DaemonInfo,
    ports: Arc<dyn PromptPort>,
    connection: Arc<FacadeConnection>,
) {
    let negotiated = connection.is_negotiated();
    // Queued here, on the socket loop, so arrival order is acquisition order.
    let wait = session_id
        .as_deref()
        .map(|id| connection.enqueue_prompt_lock(id));
    let steer = matches!(&frame, InboundFrame::Request(request)
        if request.method == "session/prompt" && request.params.as_ref()
            .and_then(|params| params.get("_meta")?.get(MAINFRAME_META_NAMESPACE))
            .and_then(|meta| serde_json::from_value::<PromptSendMeta>(meta.clone()).ok())
            .is_some_and(|meta| meta.wants_steer()));
    let request_id = match &frame {
        InboundFrame::Request(request) => request.id.clone(),
        _ => None,
    };
    tokio::spawn(async move {
        let _guard = match wait {
            Some(wait) if steer => {
                match tokio::time::timeout(std::time::Duration::from_secs(5), wait.guard()).await {
                    Ok(guard) => Some(guard),
                    Err(_) => {
                        connection
                            .send_json(&rpc::error_response(request_id, steer_lock_timeout()));
                        return;
                    }
                }
            }
            Some(wait) => Some(wait.guard().await),
            None => None,
        };
        let task_conn = Arc::clone(&connection);
        // Its own task, so a panic in the dispatch cannot leave a
        // `session/prompt` unanswered: its promise has no other end, and a
        // connection-level heartbeat never reveals one missing reply.
        let work = tokio::spawn(async move {
            let outcome = dispatch_with_prompt(frame, &daemon, ports.as_ref(), negotiated).await;
            if let Some(reply) = outcome.reply {
                task_conn.send_raw(reply);
            }
        });
        if let Err(err) = work.await {
            report_session_failure(&connection, session_id.as_deref(), request_id, err);
        }
    });
}

fn report_session_failure(
    connection: &FacadeConnection,
    session_id: Option<&str>,
    request_id: Option<RequestId>,
    err: tokio::task::JoinError,
) {
    error!(
        error = %err,
        session_id = session_id.unwrap_or("<none>"),
        answered = request_id.is_some(),
        "session method failed"
    );
    if let Some(id) = request_id {
        connection.send_json(&rpc::error_response(
            Some(id),
            rpc::internal_error("session method failed"),
        ));
    }
}

fn steer_lock_timeout() -> mainframe_types::acp::jsonrpc::JsonRpcErrorObject {
    let reason = "The session is busy. Try sending again.";
    let mut error = rpc::internal_error(reason);
    error.data = Some(serde_json::json!({
        MAINFRAME_META_NAMESPACE: { "reason": reason, "neverDelivered": true }
    }));
    error
}
