//! Queue controls: edits, taking a message back, Resume, Send now on a held queue, and per-row recovery.
use super::*;
use mainframe_chat::chat_manager::QueuedCancel;

#[derive(Deserialize)]
struct QueueEditBody {
    content: Option<String>,
}

/// The edited text runs what it names, as a new prompt's text would.
pub(super) async fn queue_edit(
    State(ctx): State<Arc<AppCtx>>,
    Path((id, message_id)): Path<(String, String)>,
    body: Bytes,
) -> Response {
    let Some(content) = parse_body::<QueueEditBody>(&body)
        .and_then(|b| b.content)
        .filter(|c| !c.is_empty())
    else {
        return fail(StatusCode::BAD_REQUEST, "content is required");
    };
    match chat_exists(&ctx, &id).await {
        Ok(false) => return crate::respond::ApiError::chat_not_found().into_response(),
        Ok(true) => {}
        Err(resp) => return resp.into_response(),
    }
    let runs = crate::acp_ws::session_commands::edit_invocation(&ctx, &id, &content).await;
    let cm = &ctx.chat.chat_manager;
    match cm
        .edit_queued_message(&id, &message_id, &content, runs)
        .await
    {
        Ok(()) => ok_empty(),
        Err(mainframe_chat::chat_manager::SendError::QueuedMessageGone) => (
            StatusCode::CONFLICT,
            axum::Json(serde_json::json!({ "code": "queued_message_gone" })),
        )
            .into_response(),
        Err(err) => crate::respond::fail_internal(
            format!("queue.edit failed chat_id={}", id),
            &err,
            err.to_string(),
        ),
    }
}

/// `{ "cancelled": true, "message": … }` with the message as the queue last
/// held it, or `{ "cancelled": false, "reason": … }`. Only `sent` means the
/// message reached the provider.
fn queue_cancel_body(outcome: QueuedCancel) -> serde_json::Value {
    let reason = match outcome {
        QueuedCancel::Cancelled(message) => {
            return serde_json::json!({ "cancelled": true, "message": message });
        }
        QueuedCancel::Sent => "sent",
        QueuedCancel::Unknown => "unknown",
        QueuedCancel::NotFound => "not_found",
    };
    serde_json::json!({ "cancelled": false, "reason": reason })
}

pub(super) async fn queue_cancel(
    State(ctx): State<Arc<AppCtx>>,
    Path((id, message_id)): Path<(String, String)>,
) -> Response {
    match chat_exists(&ctx, &id).await {
        Ok(false) => return crate::respond::ApiError::chat_not_found().into_response(),
        Ok(true) => {}
        Err(resp) => return resp.into_response(),
    }
    let cm = &ctx.chat.chat_manager;
    match cm.cancel_queued_message_outcome(&id, &message_id).await {
        Ok(outcome) => ok(queue_cancel_body(outcome)),
        Err(err) => crate::respond::fail_internal(
            format!("queue.cancel failed chat_id={}", id),
            &err,
            err.to_string(),
        ),
    }
}

/// `{ "state": "queued", "message": … }`, or a `state` of `delivered`,
/// `unknown` or `not_found`.
pub(super) async fn queue_status(
    State(ctx): State<Arc<AppCtx>>,
    Path((id, message_id)): Path<(String, String)>,
) -> Response {
    match chat_exists(&ctx, &id).await {
        Ok(false) => return crate::respond::ApiError::chat_not_found().into_response(),
        Ok(true) => {}
        Err(resp) => return resp.into_response(),
    }
    let manager = &ctx.chat.chat_manager;
    match manager.queued_message_status(&id, &message_id).await {
        Ok(status) => ok(status),
        Err(err) => crate::respond::fail_internal(
            format!("queue.status failed chat_id={id}"),
            &err,
            "Could not check whether the message was sent.",
        ),
    }
}

pub(super) async fn queue_resume(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Response {
    match chat_exists(&ctx, &id).await {
        Ok(false) => return crate::respond::ApiError::chat_not_found().into_response(),
        Ok(true) => {}
        Err(resp) => return resp.into_response(),
    }
    match ctx.chat.chat_manager.resume_maintenance_queue(&id).await {
        Ok(()) => ok_empty(),
        Err(err) => crate::respond::fail_internal(
            format!("queue.resume failed chat_id={id}"),
            &err,
            err.to_string(),
        ),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct QueueSendNowBody {
    message_id: Option<String>,
}

/// Send now on a queue held by the provider's work, for the clicked row.
pub(super) async fn queue_send_now(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    let Some(message_id) = parse_body::<QueueSendNowBody>(&body)
        .and_then(|b| b.message_id)
        .filter(|m| !m.is_empty())
    else {
        return fail(StatusCode::BAD_REQUEST, "messageId is required");
    };
    match chat_exists(&ctx, &id).await {
        Ok(false) => return crate::respond::ApiError::chat_not_found().into_response(),
        Ok(true) => {}
        Err(resp) => return resp.into_response(),
    }
    let manager = &ctx.chat.chat_manager;
    match manager.send_held_queue_now(&id, &message_id).await {
        Ok(()) => ok_empty(),
        Err(err @ mainframe_chat::chat_manager::SendError::SendNowStale) => {
            fail(StatusCode::CONFLICT, err.to_string())
        }
        Err(err) => crate::respond::fail_internal(
            format!("queue.send_now failed chat_id={id}"),
            &err,
            err.to_string(),
        ),
    }
}

pub(super) async fn queue_recovery(
    State(ctx): State<Arc<AppCtx>>,
    Path((id, message_id, action)): Path<(String, String, String)>,
) -> Response {
    let manager = &ctx.chat.chat_manager;
    let result = match action.as_str() {
        "confirm" => manager.confirm_uncertain_input(&id, &message_id).await,
        _ => return axum::http::StatusCode::NOT_FOUND.into_response(),
    };
    match result {
        Ok(()) => ok_empty(),
        Err(err) => crate::respond::fail_internal(
            format!("queue recovery failed chat_id={id}"),
            &err,
            err.to_string(),
        ),
    }
}
