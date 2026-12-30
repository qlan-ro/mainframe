//! Tag CRUD and per-chat tag assignment.
//!
//! `TagColor` is the shared palette enum (an out-of-palette color fails the body
//! parse → 400). Mutating handlers answer a rejected name with a 400 and a
//! missing tag with a 404, both with the verbatim message; any other store
//! failure, like every read failure, is the opaque 500. DELETE deviates from the
//! rest of the API on purpose: it ends
//! 204 with NO body, not the `{success}` envelope (wire contract:
//! `packages/ui/src/lib/api/tags.ts` sends it through `requestNoContent`).

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch};
use mainframe_types::tags::TagColor;
use serde::Deserialize;

use crate::ctx::AppCtx;
use crate::respond::fail_or_internal;
use crate::respond::{ApiError, fail, ok};
use crate::routes::body::parse_body;
use crate::routes::chat_discard::refuse_if_temporary;

#[derive(Deserialize)]
struct CreateBody {
    name: String,
    color: Option<TagColor>,
}

#[derive(Deserialize)]
struct PatchBody {
    rename: Option<String>,
    color: Option<TagColor>,
}

#[derive(Deserialize)]
struct SetChatTagsBody {
    tags: Vec<String>,
}

async fn list(State(ctx): State<Arc<AppCtx>>) -> Response {
    match ctx.core.db.call(|db| db.tags.list()).await {
        Ok(tags) => ok(tags),
        Err(err) => crate::async_err::internal_error("list tags", &err),
    }
}

async fn create(State(ctx): State<Arc<AppCtx>>, body: Bytes) -> Response {
    let Some(parsed): Option<CreateBody> = parse_body(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    let CreateBody { name, color } = parsed;
    match ctx
        .core
        .db
        .call(move |db| db.tags.upsert(&name, color))
        .await
    {
        Ok(tag) => (StatusCode::CREATED, ok(tag)).into_response(),
        Err(err) => fail_or_internal("create tag", &err),
    }
}

async fn update(State(ctx): State<Arc<AppCtx>>, Path(name): Path<String>, body: Bytes) -> Response {
    let Some(parsed): Option<PatchBody> = parse_body(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    if parsed.rename.is_none() && parsed.color.is_none() {
        return fail(StatusCode::BAD_REQUEST, "rename or color required");
    }

    let lookup = name.clone();
    match ctx.core.db.call(move |db| db.tags.get(&lookup)).await {
        Ok(Some(_)) => {}
        Ok(None) => return fail(StatusCode::NOT_FOUND, "Tag not found"),
        Err(err) => return crate::async_err::internal_error("get tag", &err),
    }

    let PatchBody { rename, color } = parsed;
    let result = ctx
        .core
        .db
        .call(move |db| {
            if let Some(ref new_name) = rename {
                db.tags.rename(&name, new_name)?;
            }
            let final_name = rename.as_deref().unwrap_or(&name).to_string();
            if let Some(color) = color {
                db.tags.set_color(&final_name, color)?;
            }
            db.tags.get(&final_name)
        })
        .await;
    match result {
        Ok(tag) => {
            sync_loaded_chats(&ctx).await;
            ok(tag)
        }
        Err(err) => fail_or_internal("update tag", &err),
    }
}

/// Brings every loaded chat's tags up to date after a change to the tag itself.
async fn sync_loaded_chats(ctx: &AppCtx) {
    let manager = &ctx.chat.chat_manager;
    let ids = manager.loaded_chat_ids();
    let read = ctx.core.db.call(move |db| {
        let tags = db.chat_tags.bulk_for_chats(&ids)?;
        Ok((ids, tags))
    });
    match read.await {
        Ok((ids, mut tags)) => {
            for id in ids {
                let tags = tags.remove(&id).unwrap_or_default();
                manager.sync_chat_tags(&id, tags);
            }
        }
        Err(error) => tracing::warn!(%error, "failed to refresh the tags of loaded chats"),
    }
}

async fn remove(State(ctx): State<Arc<AppCtx>>, Path(name): Path<String>) -> Response {
    let lookup = name.clone();
    match ctx.core.db.call(move |db| db.tags.get(&lookup)).await {
        Ok(Some(_)) => {}
        Ok(None) => return fail(StatusCode::NOT_FOUND, "Tag not found"),
        Err(err) => return crate::async_err::internal_error("get tag", &err),
    }
    match ctx.core.db.call(move |db| db.tags.remove(&name)).await {
        Ok(()) => {
            sync_loaded_chats(&ctx).await;
            StatusCode::NO_CONTENT.into_response()
        }
        Err(err) => crate::async_err::internal_error("remove tag", &err),
    }
}

async fn list_chat_tags(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    match ctx
        .core
        .db
        .call(move |db| db.chat_tags.list_for_chat(&id))
        .await
    {
        Ok(tags) => ok(tags),
        Err(err) => crate::async_err::internal_error("list chat tags", &err),
    }
}

async fn set_chat_tags(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Response, ApiError> {
    let Some(parsed): Option<SetChatTagsBody> = parse_body(&body) else {
        return Err(ApiError::BadRequest("Invalid request body".into()));
    };
    let chat = ctx.require_chat(&id).await?;
    if let Some(response) = refuse_if_temporary(&chat, "tag") {
        return Ok(response);
    }
    let tags = parsed.tags;
    let chat_id = id.clone();
    let result = ctx
        .core
        .db
        .call(move |db| {
            db.chat_tags.set_for_chat(&chat_id, &tags, &db.tags)?;
            db.chat_tags.list_for_chat(&chat_id)
        })
        .await;
    match result {
        Ok(persisted) => {
            let manager = &ctx.chat.chat_manager;
            manager.sync_chat_tags(&id, persisted.clone());
            Ok(ok(persisted))
        }
        Err(err) => Ok(fail_or_internal("set chat tags", &err)),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/tags", get(list).post(create))
        .route("/api/tags/{name}", patch(update).delete(remove))
        .route(
            "/api/chats/{id}/tags",
            get(list_chat_tags).put(set_chat_tags),
        )
}

#[cfg(test)]
mod tests {

    use super::*;
    use crate::ctx::AppCtx;

    use crate::test_support::read_json as read;

    #[tokio::test]
    async fn set_chat_tags_refuses_a_temporary_chat_409() {
        let ctx = AppCtx::test_ctx();
        let chat_id = ctx
            .core
            .db
            .call(|db| {
                let project = db.projects.create("/tmp/tags-temp", None)?;
                db.chats
                    .create(&mainframe_types::chat::NewChat {
                        project_id: project.id,
                        adapter_id: "claude".to_string(),
                        temporary: true,
                        ..Default::default()
                    })
                    .map(|c| c.id)
            })
            .await
            .unwrap();

        let resp = set_chat_tags(
            State(ctx.clone()),
            Path(chat_id),
            axum::body::Bytes::from(r#"{"tags":["feature"]}"#),
        )
        .await;
        let (status, body) = read(resp).await.unwrap();
        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(body["error"], "cannot tag a temporary session");
    }
}
