//! What only a conversation's initiator may do: stop its run and answer an
//! ordinary tool permission once. Only the initiator may review the input.

use std::sync::Arc;

use axum::Extension;
use axum::extract::{Path, State};
use axum::response::Response;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use mainframe_acp::gates;
use mainframe_chat::permission_handler::PermissionError;
use mainframe_db::shared_bots;
use mainframe_types::acp::permission::{
    PermissionOptionKind, RequestPermissionOutcome, RequestPermissionResponse,
};
use mainframe_types::adapter::ControlRequest;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};

use super::access::Access;
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

const NOT_YOURS: &str =
    "Only the person who started this conversation can stop it or answer its requests.";
const GONE: &str = "This request is no longer waiting for an answer.";
const SPECIAL: [&str; 2] = ["AskUserQuestion", "ExitPlanMode"];

/// The initiator's view of the request the run waits on.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Ask {
    id: String,
    tool_name: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct AnswerBody {
    permission_id: String,
    decision: Decision,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Decision {
    Allow,
    Deny,
}

pub(super) fn opaque(chat_id: &str, request_id: &str) -> String {
    let digest = Sha256::digest(format!("{chat_id}\0{request_id}").as_bytes());
    URL_SAFE_NO_PAD.encode(&digest[..18])
}

/// A tool permission with both a once-only allow and a reject: never a
/// question, a plan approval or a choice that saves a rule.
fn ordinary(request: &ControlRequest) -> bool {
    let kinds: Vec<_> = gates::offered_options(request)
        .into_iter()
        .map(|option| option.kind)
        .collect();
    !SPECIAL.contains(&request.tool_name.as_str())
        && kinds.contains(&PermissionOptionKind::AllowOnce)
        && kinds.contains(&PermissionOptionKind::RejectOnce)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Waiting {
    waiting: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    waiting_reason: Option<&'static str>,
}

pub(super) fn pending(ctx: &AppCtx, chat_id: &str, initiator: bool) -> (Waiting, Option<Ask>) {
    let requests = ctx.chat.chat_manager.pending_permissions(chat_id);
    let own = requests.first().filter(|_| initiator);
    let status = Waiting {
        waiting: !requests.is_empty(),
        waiting_reason: own.map(|request| match request.tool_name.as_str() {
            "AskUserQuestion" => "question",
            "ExitPlanMode" => "plan",
            _ => "permission",
        }),
    };
    let ask = own.filter(|request| ordinary(request)).map(|request| Ask {
        id: opaque(chat_id, &request.request_id),
        tool_name: request.tool_name.clone(),
    });
    (status, ask)
}

/// The chat behind the caller's own visible session of this bot.
async fn own_chat(ctx: &AppCtx, access: &Access, id: String) -> Result<String, ApiError> {
    let bot = access.bot.id.clone();
    let (session, chat_id) = ctx
        .core
        .db
        .call(move |db| shared_bots::session(db.connection(), &bot, &id))
        .await?
        .ok_or_else(|| ApiError::NotFound("Conversation not found".into()))?;
    if session.membership_id != access.membership_id {
        return Err(ApiError::new(axum::http::StatusCode::FORBIDDEN, NOT_YOURS));
    }
    Ok(chat_id)
}

pub(super) async fn stop(
    State(ctx): State<Arc<AppCtx>>,
    Extension(access): Extension<Arc<Access>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let chat_id = own_chat(&ctx, &access, id).await?;
    let manager = &ctx.chat.chat_manager;
    if !manager.is_chat_working(&chat_id) && manager.get_queued_for_chat(&chat_id).is_empty() {
        return Err(ApiError::Conflict(
            "Nothing is running in this conversation.".into(),
        ));
    }
    manager.interrupt_chat(&chat_id).await.map_err(|error| {
        tracing::warn!(%error, "stopping a shared bot run failed");
        ApiError::Unavailable("Couldn’t stop the run. Try again.".into())
    })?;
    Ok(ok(json!({ "stopped": true })))
}

fn current_request(
    ctx: &AppCtx,
    chat_id: &str,
    permission_id: &str,
) -> Result<ControlRequest, ApiError> {
    let request = ctx
        .chat
        .chat_manager
        .pending_permissions(chat_id)
        .into_iter()
        .find(|request| opaque(chat_id, &request.request_id) == permission_id)
        .ok_or_else(|| ApiError::Conflict(GONE.into()))?;
    if !ordinary(&request) {
        return Err(ApiError::Conflict(
            "This request can’t be answered from a shared conversation.".into(),
        ));
    }
    Ok(request)
}

pub(super) async fn review(
    State(ctx): State<Arc<AppCtx>>,
    Extension(access): Extension<Arc<Access>>,
    Path((id, permission_id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let chat_id = own_chat(&ctx, &access, id).await?;
    let request = current_request(&ctx, &chat_id, &permission_id)?;
    Ok(ok(request.input))
}

pub(super) async fn answer(
    State(ctx): State<Arc<AppCtx>>,
    Extension(access): Extension<Arc<Access>>,
    Path(id): Path<String>,
    body: RequestJson<AnswerBody>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    let chat_id = own_chat(&ctx, &access, id).await?;
    let manager = &ctx.chat.chat_manager;
    let request = current_request(&ctx, &chat_id, &body.permission_id)?;
    let wanted = match body.decision {
        Decision::Allow => PermissionOptionKind::AllowOnce,
        Decision::Deny => PermissionOptionKind::RejectOnce,
    };
    let response = gates::offered_options(&request)
        .into_iter()
        .find(|option| option.kind == wanted)
        .map(|option| RequestPermissionResponse {
            outcome: RequestPermissionOutcome::Selected {
                option_id: option.option_id,
            },
            meta: None,
        })
        .and_then(|reply| gates::parse_answer(&request, reply).ok())
        .ok_or_else(|| ApiError::Conflict(GONE.into()))?;
    manager
        .respond_to_permission(&chat_id, response)
        .await
        .map_err(|error| match error {
            PermissionError::Stopping(_) => ApiError::Conflict(GONE.into()),
            PermissionError::AlreadyAnswering => {
                ApiError::Conflict("Someone else is already answering this request.".into())
            }
            error => {
                tracing::warn!(%error, "answering a shared bot request failed");
                ApiError::Unavailable("Couldn’t send your answer. Try again.".into())
            }
        })?;
    Ok(ok(json!({ "answered": true })))
}
