use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use mainframe_orchestration::input::check_id;
use mainframe_types::html_preview::HtmlPreview;
use mainframe_types::html_preview::is_tool_call_id;
use serde::Deserialize;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};

mod live;
mod report_tunnels;
mod tickets;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewQuery {
    /// The call whose transcript row asks for the preview.
    tool_call_id: Option<String>,
}

async fn mint_ticket(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat_id, preview_id)): Path<(String, String)>,
    Query(query): Query<PreviewQuery>,
) -> Result<Response, ApiError> {
    let tool_call_id = query.tool_call_id.unwrap_or_default();
    if check_id("chatId", &chat_id).is_err()
        || check_id("previewId", &preview_id).is_err()
        || !is_tool_call_id(&tool_call_id)
    {
        return Err(ApiError::BadRequest("Invalid id".into()));
    }
    load_preview(
        &ctx,
        chat_id.clone(),
        tool_call_id.clone(),
        preview_id.clone(),
    )
    .await?;
    ticket_response(tickets::issue(chat_id, tool_call_id, preview_id))
}

fn ticket_response(ticket: Option<String>) -> Result<Response, ApiError> {
    let ticket = ticket.ok_or_else(|| ApiError::Unavailable("Preview service busy".into()))?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        ok(json!({ "ticket": ticket })),
    )
        .into_response())
}

async fn load_preview(
    ctx: &AppCtx,
    chat_id: String,
    tool_call_id: String,
    preview_id: String,
) -> Result<HtmlPreview, ApiError> {
    ctx.core
        .db
        .call(move |db| db.html_previews.get(&chat_id, &tool_call_id, &preview_id))
        .await
        .map_err(|err| ApiError::internal("get html preview", &err))?
        .ok_or_else(not_found)
}

fn not_found() -> ApiError {
    ApiError::NotFound("Preview not found".into())
}

const HEAD: &str = include_str!("html_previews/head.html");

const POLICY: &str = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; \
style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; \
frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'";

#[derive(Deserialize)]
struct DocumentQuery {
    ticket: Option<String>,
}

async fn document(
    State(ctx): State<Arc<AppCtx>>,
    Path(preview_id): Path<String>,
    Query(query): Query<DocumentQuery>,
) -> Result<Response, ApiError> {
    let (chat_id, call_id) = query
        .ticket
        .and_then(|token| tickets::redeem(&token, &preview_id))
        .ok_or_else(not_found)?;
    let preview = load_preview(&ctx, chat_id, call_id, preview_id).await?;
    Ok(document_response(format!("{HEAD}{}", preview.html).into()))
}

fn document_response(body: axum::body::Body) -> Response {
    (
        [
            (header::CONTENT_TYPE, "text/html; charset=utf-8"),
            (header::CONTENT_SECURITY_POLICY, POLICY),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::REFERRER_POLICY, "no-referrer"),
            (header::CACHE_CONTROL, "no-store"),
            (
                header::HeaderName::from_static("cross-origin-resource-policy"),
                "cross-origin",
            ),
        ],
        body,
    )
        .into_response()
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{chatId}/html-previews", get(live::status))
        .route(
            "/api/chats/{chatId}/html-previews/{previewId}",
            post(mint_ticket),
        )
        .route(
            "/api/chats/{chatId}/html-previews/live/{toolCallId}",
            post(live::mint_ticket),
        )
}

#[derive(Deserialize)]
struct HostQuery {
    tunnels: Option<String>,
}

async fn workspace_host(
    State(ctx): State<Arc<AppCtx>>,
    Query(query): Query<HostQuery>,
) -> Response {
    let sources = report_tunnels::connections(&ctx, query.tunnels.as_deref());
    const HOST_POLICY: &str = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' data:; \
        style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; connect-src {sources}; \
        frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'";
    (
        [
            (header::CONTENT_TYPE, "text/html; charset=utf-8"),
            (
                header::CONTENT_SECURITY_POLICY,
                HOST_POLICY.replace("{sources}", &sources).as_str(),
            ),
            (header::REFERRER_POLICY, "no-referrer"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::CACHE_CONTROL, "no-store"),
            (
                header::HeaderName::from_static("x-dns-prefetch-control"),
                "off",
            ),
            (
                header::HeaderName::from_static("cross-origin-resource-policy"),
                "cross-origin",
            ),
        ],
        include_str!("workspace_html/host.html"),
    )
        .into_response()
}

pub fn document_router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/html-preview-document/workspace/host",
            get(workspace_host),
        )
        .route("/api/html-preview-document/live", get(live::document))
        .route(
            "/api/html-preview-document/{previewId}",
            get(document).head(|| async { StatusCode::METHOD_NOT_ALLOWED }),
        )
}
