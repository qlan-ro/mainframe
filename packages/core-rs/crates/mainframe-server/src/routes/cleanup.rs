use crate::{
    chat_viewers::DaemonChatViewers,
    ctx::AppCtx,
    respond::{ApiError, fail, ok},
    routes::body::parse_body,
};
use axum::{
    Router,
    body::Bytes,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::post,
};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use mainframe_chat::chat_viewers::ChatViewers;
use mainframe_db::{
    DbError,
    cleanup::{Plan, Scope, cleanup},
};
use mainframe_plugins::{PluginError, attachment_context::FsAttachmentContext};
use mainframe_types::events::DaemonEvent;
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{collections::HashSet, path::Path, sync::Arc};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Selection {
    scope: Scope,
    days: u32,
    protected_ids: HashSet<String>,
    preview: Option<String>,
    #[serde(default)]
    confirm: bool,
}

pub(crate) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/cleanup/preview",
            post(|State(ctx), body: Bytes| handle(ctx, body, false)),
        )
        .route(
            "/api/cleanup/delete",
            post(|State(ctx), body: Bytes| handle(ctx, body, true)),
        )
}

async fn handle(ctx: Arc<AppCtx>, body: Bytes, execute: bool) -> Response {
    let Some(selection) = parse_body::<Selection>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Choose a cleanup scope and age");
    };
    if selection.days == 0 || (execute && (!selection.confirm || selection.preview.is_none())) {
        return fail(
            StatusCode::BAD_REQUEST,
            "Preview and confirm before deleting history",
        );
    }
    match run(ctx, selection, execute).await {
        Ok(Some(result)) => ok(result),
        Ok(None) => fail(
            StatusCode::CONFLICT,
            "History changed. Preview the selection again.",
        ),
        Err(err) => ApiError::internal("cleanup history", err).into_response(),
    }
}

fn fingerprint(
    selection: &Selection,
    plan: &Plan,
    attachments: &[String],
) -> Result<String, DbError> {
    let bytes = serde_json::to_vec(&(selection.scope, selection.days, plan, attachments))?;
    Ok(URL_SAFE_NO_PAD.encode(Sha256::digest(bytes)))
}

fn collect(
    db: &mainframe_db::DatabaseManager,
    ctx: &AppCtx,
    selection: &Selection,
    confirmed: Option<&str>,
    attachments: &[String],
) -> Result<Plan, DbError> {
    let viewers = DaemonChatViewers::new(ctx.chat.facade_hub.clone(), ctx.infra.ws_clients.clone());
    let protected = |id: &str| {
        selection.protected_ids.contains(id)
            || ctx.chat.chat_manager.is_chat_loaded(id)
            || viewers.is_viewed(id)
            || ctx.chat.chat_manager.queued_message_count(id) > 0
            || !ctx.core.background_tasks.list_live(id).is_empty()
    };
    cleanup(
        db,
        selection.scope,
        selection.days,
        protected,
        confirmed.is_some(),
        |plan| Ok(confirmed == Some(&*fingerprint(selection, plan, attachments)?)),
    )
}

fn todo_attachments(data_dir: &Path) -> FsAttachmentContext {
    FsAttachmentContext::new(data_dir.join("plugins/todos/attachments"))
}

async fn todo_attachment_ids(data_dir: &Path, plan: &Plan) -> Result<Vec<String>, PluginError> {
    let store = todo_attachments(data_dir);
    let mut ids = Vec::new();
    for todo_id in plan.todos.keys() {
        ids.extend(store.list(todo_id).await?.into_iter().map(|file| file.id));
    }
    Ok(ids)
}

async fn delete_todo_attachments(data_dir: &Path, plan: &Plan) {
    let store = todo_attachments(data_dir);
    for todo_id in plan.todos.keys() {
        if let Err(err) = store.delete_all(todo_id).await {
            tracing::error!(todo_id, error = %err, "failed to remove a deleted task's attachments");
        }
    }
}

async fn run(
    ctx: Arc<AppCtx>,
    selection: Selection,
    execute: bool,
) -> Result<Option<serde_json::Value>, PluginError> {
    let db = ctx.core.db.clone();
    let (ctx, selection, plan) = db
        .call(move |db| {
            let plan = collect(db, &ctx, &selection, None, &[])?;
            Ok((ctx, selection, plan))
        })
        .await?;
    let attachments = todo_attachment_ids(&ctx.core.data_dir, &plan).await?;
    let preview = fingerprint(&selection, &plan, &attachments)?;
    let result = json!({
        "preview":preview, "chats":plan.chats.len(), "runs":plan.runs.len(), "todos":plan.todos.len(),
        "attachments":attachments.len(),
        "archived":plan.chats.values().filter(|chat|chat.archived()).count(),
        "delegated":plan.chats.values().filter(|chat|chat.delegated).count()
    });
    if !execute {
        return Ok(Some(result));
    }
    if selection.preview.as_ref() != Some(&preview) {
        return Ok(None);
    }
    let ids = plan.chats.keys().map(String::as_str).collect::<Vec<_>>();
    let claims = ctx.chat.chat_manager.hold_for_cleanup(&ids).await;
    let data_dir = ctx.core.data_dir.clone();
    let deleted = db
        .call(move |db| {
            let _claims = claims;
            let checked = collect(db, &ctx, &selection, Some(&preview), &attachments)?;
            if fingerprint(&selection, &checked, &attachments)? != preview {
                return Ok(None);
            }
            for id in checked.chats.into_keys() {
                let event = DaemonEvent::ChatEnded { chat_id: id };
                let _ = ctx.core.broadcast.send(event); /* expected */
            }
            Ok(Some(result))
        })
        .await?;
    if deleted.is_some() {
        delete_todo_attachments(&data_dir, &plan).await;
    }
    Ok(deleted)
}
