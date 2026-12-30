//! Attachment upload (POST), serve (GET) and removal (DELETE), backed by the services
//! `AttachmentStore`.
//!
//! `AppCtx.services.attachments` is always present (an `Arc<AttachmentStore>`),
//! so there is no "attachment store not configured" error path. The routes
//! enforce the count/size/mediaType limits, settle the kind, and 404 a missing
//! attachment on GET.

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, post};
use mainframe_services::attachment::attachment_store::AttachmentKind;
use mainframe_services::attachment::{Removal, StoredAttachment};
use mainframe_types::content::is_prompt_image_type;
use serde::Deserialize;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::respond::{ApiError, fail, ok, ok_empty};

/// 5 MB — `MAX_ATTACHMENT_SIZE_BYTES`.
const MAX_ATTACHMENT_SIZE_BYTES: usize = 5 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadAttachmentsBody {
    attachments: Vec<UploadAttachmentItem>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct UploadAttachmentItem {
    name: String,
    media_type: String,
    data: String,
    kind: Option<AttachmentKind>,
    original_path: Option<String>,
}

fn prepare(attachments: Vec<UploadAttachmentItem>) -> Result<Vec<StoredAttachment>, &'static str> {
    if attachments.is_empty() || attachments.len() > 10 {
        return Err("Between 1 and 10 attachments required");
    }
    attachments.into_iter().map(prepare_item).collect()
}

fn prepare_item(item: UploadAttachmentItem) -> Result<StoredAttachment, &'static str> {
    if item.name.is_empty() || item.media_type.is_empty() || item.data.is_empty() {
        return Err("Invalid attachment");
    }
    let size = mainframe_types::base64_data::decode_lenient(&item.data).len();
    if size > MAX_ATTACHMENT_SIZE_BYTES {
        return Err("Attachment exceeds 5MB limit");
    }
    let kind = match item.kind {
        Some(AttachmentKind::File) => AttachmentKind::File,
        _ if is_prompt_image_type(&item.media_type) => AttachmentKind::Image,
        _ => AttachmentKind::File,
    };
    Ok(StoredAttachment {
        size_bytes: size as i64,
        name: item.name,
        media_type: item.media_type,
        data: item.data,
        kind,
        original_path: item.original_path,
        materialized_path: None,
    })
}

/// One structured record per upload outcome. Deliberately carries only the
/// chat id, item count, and byte total — never a file name, the base64
/// payload, or `original_path`.
fn log_upload(chat_id: &str, count: usize, total_bytes: usize, outcome: &str) {
    if outcome == "accepted" {
        tracing::info!(chat_id, count, total_bytes, outcome, "attachment upload");
    } else {
        tracing::warn!(chat_id, count, total_bytes, outcome, "attachment upload");
    }
}

/// Holds what a question to a bot brings along to the limits of an upload.
pub(super) fn check_files(
    files: Vec<UploadAttachmentItem>,
) -> Result<Vec<StoredAttachment>, ApiError> {
    if files.is_empty() {
        return Ok(Vec::new());
    }
    prepare(files).map_err(|reason| ApiError::BadRequest(reason.into()))
}

/// Stores checked files for a chat and returns their ids.
pub(super) async fn save_files(
    ctx: &AppCtx,
    chat_id: &str,
    files: Vec<StoredAttachment>,
) -> Result<Vec<String>, ApiError> {
    if files.is_empty() {
        return Ok(Vec::new());
    }
    let store = &ctx.services.attachments;
    let saved = store
        .save(chat_id, files)
        .await
        .map_err(|error| ApiError::internal("Failed to save attachments", error))?;
    Ok(saved.into_iter().map(|file| file.id).collect())
}

/// `POST /api/chats/:id/attachments`.
async fn upload(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>, body: Bytes) -> Response {
    let parsed: UploadAttachmentsBody = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            log_upload(&id, 0, 0, "malformed body");
            return fail(StatusCode::BAD_REQUEST, e.to_string());
        }
    };
    let count = parsed.attachments.len();
    let to_save = match prepare(parsed.attachments) {
        Ok(attachments) => attachments,
        Err(reason) => {
            log_upload(&id, count, 0, reason);
            return fail(StatusCode::BAD_REQUEST, reason);
        }
    };
    let total_bytes = to_save.iter().map(|item| item.size_bytes as usize).sum();

    match ctx.services.attachments.save(&id, to_save).await {
        Ok(saved) => {
            log_upload(&id, count, total_bytes, "accepted");
            ok(json!({ "attachments": saved }))
        }
        Err(e) => {
            log_upload(&id, count, total_bytes, "save failed");
            crate::respond::fail_or_internal("Failed to save attachments", &e)
        }
    }
}

/// `GET /api/chats/:chatId/attachments/:attachmentId`.
async fn serve(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat_id, attachment_id)): Path<(String, String)>,
) -> Response {
    match ctx.services.attachments.get(&chat_id, &attachment_id).await {
        Some(attachment) => ok(attachment),
        None => {
            tracing::warn!(chat_id, attachment_id, "attachment not found");
            fail(StatusCode::NOT_FOUND, "Attachment not found")
        }
    }
}

/// `DELETE /api/chats/:chatId/attachments/:attachmentId`, for a file taken out of the message box.
async fn remove(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat_id, attachment_id)): Path<(String, String)>,
) -> Response {
    let store = &ctx.services.attachments;
    match store.remove_unsent(&chat_id, &attachment_id).await {
        Ok(Removal::Gone) => ok_empty(),
        Ok(Removal::Sent) => fail(StatusCode::CONFLICT, "This file was sent with a message."),
        Err(e) => crate::respond::fail_or_internal("Failed to remove the attachment", &e),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{id}/attachments", post(upload))
        .route(
            "/api/chats/{chatId}/attachments/{attachmentId}",
            get(serve).delete(remove),
        )
}
