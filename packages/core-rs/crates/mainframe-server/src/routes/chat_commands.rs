//! Chat configuration, interrupt/resume/trust commands, and queue edits through ChatManager.

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{patch, post};
use serde::Deserialize;

use mainframe_types::settings::ExecutionMode;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok, ok_empty};
use crate::routes::body::parse_body;

#[path = "chat_commands_queue.rs"]
mod queue;
use queue::{queue_recovery, queue_resume, queue_send_now};

/// serde only invokes this when the key is present, so a plain `Option<T>`
/// would collapse an explicit JSON `null` into the same `None` as an absent
/// key. Wrapping in `Some` here keeps absent → outer `None` and present
/// (including `null`) → outer `Some`, which is what the `projectId` presence
/// check needs.
async fn chat_exists(ctx: &Arc<AppCtx>, id: &str) -> Result<bool, crate::respond::ApiError> {
    let lookup = id.to_string();
    match ctx.core.db.call(move |db| db.chats.get(&lookup)).await {
        Ok(chat) => Ok(chat.is_some()),
        Err(err) => Err(crate::respond::ApiError::internal("get chat", &err)),
    }
}

/// Config PATCH body: every field optional; `permissionMode` takes one of
/// `EXECUTION_MODES` from `packages/types/src/settings.ts` (no `plan`), so it
/// maps to `ExecutionMode`.
#[derive(Deserialize)]
struct UpdateChatConfigBody {
    #[serde(rename = "adapterId")]
    adapter_id: Option<String>,
    model: Option<String>,
    #[serde(rename = "permissionMode")]
    permission_mode: Option<ExecutionMode>,
    #[serde(rename = "planMode")]
    plan_mode: Option<bool>,
    /// A chat's project is fixed at creation. Detected as an explicit
    /// field (present at all, any value including `null`) rather than
    /// `deny_unknown_fields`, because other clients may send extra keys today.
    #[serde(
        rename = "projectId",
        default,
        deserialize_with = "mainframe_types::serde_util::double_option"
    )]
    project_id: Option<Option<serde_json::Value>>,
}

async fn update_config(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    // A non-object body or a bad permissionMode enum fails the parse → 400.
    let Some(cfg) = parse_body::<UpdateChatConfigBody>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    if cfg.project_id.is_some() {
        return fail(StatusCode::BAD_REQUEST, "projectId cannot be changed");
    }
    match chat_exists(&ctx, &id).await {
        Ok(false) => return crate::respond::ApiError::chat_not_found().into_response(),
        Ok(true) => {}
        Err(resp) => return resp.into_response(),
    }
    let cm = &ctx.chat.chat_manager;
    match cm
        .update_chat_config(
            &id,
            cfg.adapter_id,
            cfg.model,
            cfg.permission_mode,
            cfg.plan_mode,
        )
        .await
    {
        Ok(()) => match cm.get_chat(&id) {
            Some(chat) => ok(chat),
            None => crate::respond::ApiError::chat_not_found().into_response(),
        },
        Err(err) => crate::respond::fail_internal(
            format!("updateChatConfig failed chat_id={}", id),
            &err,
            err.to_string(),
        ),
    }
}

async fn interrupt(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    match chat_exists(&ctx, &id).await {
        Ok(false) => return crate::respond::ApiError::chat_not_found().into_response(),
        Ok(true) => {}
        Err(resp) => return resp.into_response(),
    }
    let cm = &ctx.chat.chat_manager;
    let codex = cm
        .get_chat(&id)
        .is_some_and(|chat| chat.adapter_id == "codex");
    let outcome = super::delegated_tasks::run_to_completion({
        let id = id.clone();
        async move { ctx.chat.chat_manager.stop_chat(&id).await }
    })
    .await;
    let outcome = match outcome {
        Ok(outcome) => outcome,
        Err(err) => {
            tracing::error!(chat_id = id, error = %err, "Stop task failed");
            return fail(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not stop the chat.",
            );
        }
    };
    match outcome {
        Ok(outcome) if codex => ok(serde_json::json!({"outcome": outcome})),
        Ok(_) => ok_empty(),
        Err(err) => crate::respond::fail_internal(
            format!("interrupt failed chat_id={id}"),
            &err,
            if codex || matches!(err, mainframe_chat::chat_manager::SendError::Adapter(_)) {
                "Could not stop the chat."
            } else {
                "Could not save the queue before stopping."
            },
        ),
    }
}

async fn turn_health(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    match chat_exists(&ctx, &id).await {
        Ok(true) => ok(serde_json::json!({"stalled": ctx.chat.chat_manager.turn_is_stalled(&id)})),
        Ok(false) => crate::respond::ApiError::chat_not_found().into_response(),
        Err(response) => response.into_response(),
    }
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResumeQuery {
    wait_for: Option<ResumeWaitFor>,
    #[serde(default)]
    initial_window: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum ResumeWaitFor {
    Transcript,
}

#[cfg(test)]
#[path = "chat_commands_resume_tests.rs"]
mod resume_tests;

#[cfg(test)]
#[path = "chat_commands_stop_tests.rs"]
mod stop_tests;

async fn resume(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(query): Query<ResumeQuery>,
) -> Response {
    match chat_exists(&ctx, &id).await {
        Ok(false) => return crate::respond::ApiError::chat_not_found().into_response(),
        Ok(true) => {}
        Err(resp) => return resp.into_response(),
    }
    let cm = &ctx.chat.chat_manager;
    if query.wait_for.is_some() {
        // A first window the resume can answer without the whole history (a
        // persisted tail, or the adapter's newest pages) needs no restore
        // first: the resume completes the history in the background after
        // its reply. Restoring here would fill the history before the resume
        // arrives and leave it nothing to answer from.
        if query.initial_window
            && (ctx.chat.facade_hub.initial_history_ready(cm, &id).await
                || cm.adapter_window_candidate(&id).await)
        {
            cm.publish_initial_history_state(&id);
            return ok_empty();
        }
        cm.resume_transcript(&id).await;
    } else {
        cm.resume_chat(&id).await;
    }
    ok_empty()
}

async fn trust_workspace(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    match chat_exists(&ctx, &id).await {
        Ok(false) => return crate::respond::ApiError::chat_not_found().into_response(),
        Ok(true) => {}
        Err(resp) => return resp.into_response(),
    }
    let cm = &ctx.chat.chat_manager;
    match cm.trust_workspace(&id).await {
        Ok(()) => ok_empty(),
        Err(err) => crate::respond::fail_domain(format!("trust-workspace failed id={id}"), &err),
    }
}

#[derive(Deserialize)]
struct QueueEditBody {
    content: Option<String>,
}

async fn queue_edit(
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
    let cm = &ctx.chat.chat_manager;
    match cm.edit_queued_message(&id, &message_id, &content).await {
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

/// `{ "cancelled": true }`, or `{ "cancelled": false, "reason": … }` with
/// `sent`, `unknown` or `not_found`. Only `sent` means the message reached
/// the provider.
fn queue_cancel_body(outcome: mainframe_chat::chat_manager::QueuedCancel) -> serde_json::Value {
    use mainframe_chat::chat_manager::QueuedCancel;
    match outcome {
        QueuedCancel::Cancelled => serde_json::json!({ "cancelled": true }),
        reason => serde_json::json!({ "cancelled": false, "reason": reason }),
    }
}

async fn queue_cancel(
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

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/chats/{id}/queue/{message_id}/{action}",
            post(queue_recovery),
        )
        .route("/api/chats/{id}/config", patch(update_config))
        .route(
            "/api/chats/{id}/turn-health",
            axum::routing::get(turn_health),
        )
        .route("/api/chats/{id}/interrupt", post(interrupt))
        .route("/api/chats/{id}/resume", post(resume))
        .route("/api/chats/{id}/queue/resume", post(queue_resume))
        .route("/api/chats/{id}/queue/send-now", post(queue_send_now))
        .route("/api/chats/{id}/trust-workspace", post(trust_workspace))
        .route(
            "/api/chats/{id}/queue/{messageId}",
            patch(queue_edit).delete(queue_cancel),
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    use mainframe_chat::chat_manager::QueuedCancel;
    use serde_json::json;

    #[test]
    fn queue_cancel_body_names_the_reason_only_when_not_cancelled() {
        for (outcome, expected) in [
            (QueuedCancel::Cancelled, json!({"cancelled": true})),
            (
                QueuedCancel::Sent,
                json!({"cancelled": false, "reason": "sent"}),
            ),
            (
                QueuedCancel::Unknown,
                json!({"cancelled": false, "reason": "unknown"}),
            ),
        ] {
            assert_eq!(queue_cancel_body(outcome), expected);
        }
    }
}
