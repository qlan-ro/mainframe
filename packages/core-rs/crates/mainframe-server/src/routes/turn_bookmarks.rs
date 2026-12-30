use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::get;
use mainframe_db::turn_bookmarks::{self, Bookmark};
use mainframe_types::events::DaemonEvent;

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok, ok_empty};

async fn list(State(ctx): State<Arc<AppCtx>>, Path(chat_id): Path<String>) -> Response {
    match ctx
        .core
        .db
        .call(move |db| turn_bookmarks::list(db.connection(), &chat_id))
        .await
    {
        Ok(rows) => ok(rows),
        Err(error) => crate::async_err::internal_error("list turn bookmarks", &error),
    }
}

async fn list_all(State(ctx): State<Arc<AppCtx>>) -> Result<Response, ApiError> {
    let list = |db: &mainframe_db::DatabaseManager| turn_bookmarks::list_all(db.connection());
    Ok(ok(ctx.core.db.call(list).await?))
}

async fn set(
    State(ctx): State<Arc<AppCtx>>,
    Path(chat_id): Path<String>,
    body: axum::body::Bytes,
) -> Result<Response, ApiError> {
    let Some(bookmark): Option<Bookmark> = super::body::parse_body(&body) else {
        return Err(ApiError::BadRequest("Invalid bookmark".into()));
    };
    if bookmark.message_id.is_empty()
        || bookmark.message_id.len() > 1024
        || bookmark.excerpt.chars().count() > turn_bookmarks::MAX_EXCERPT_CHARS
    {
        return Err(ApiError::BadRequest("Invalid bookmark".into()));
    }
    ctx.require_chat(&chat_id).await?;
    let id = chat_id.clone();
    let result = ctx
        .core
        .db
        .call(move |db| turn_bookmarks::insert(db.connection(), &id, bookmark))
        .await;
    Ok(changed(&ctx, chat_id, result))
}

async fn remove(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat_id, message_id)): Path<(String, String)>,
) -> Response {
    let id = chat_id.clone();
    let result = ctx
        .core
        .db
        .call(move |db| turn_bookmarks::delete(db.connection(), &id, &message_id))
        .await;
    changed(&ctx, chat_id, result)
}

fn changed(
    ctx: &AppCtx,
    chat_id: String,
    result: Result<usize, mainframe_db::DbError>,
) -> Response {
    match result {
        Ok(count) => {
            if count > 0 {
                let _ = /* expected */ ctx
                    .core
                    .broadcast
                    .send(DaemonEvent::ChatBookmarksChanged { chat_id });
            }
            ok_empty()
        }
        Err(error) => crate::async_err::internal_error("change turn bookmark", &error),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/bookmarks", get(list_all))
        .route("/api/chats/{id}/bookmarks", get(list).put(set))
        .route(
            "/api/chats/{id}/bookmarks/{messageId}",
            axum::routing::delete(remove),
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::StatusCode;

    async fn create_chat(ctx: &AppCtx) -> mainframe_types::chat::Chat {
        let project = ctx
            .core
            .db
            .call(|db| db.projects.create("/tmp/bookmark-test", None))
            .await
            .unwrap();
        create_chat_in(ctx, &project.id).await
    }

    async fn create_chat_in(ctx: &AppCtx, project_id: &str) -> mainframe_types::chat::Chat {
        let project_id = project_id.to_owned();
        ctx.core
            .db
            .call(|db| {
                db.chats.create(&mainframe_types::chat::NewChat {
                    project_id,
                    adapter_id: "claude".into(),
                    ..Default::default()
                })
            })
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn bookmarks_are_idempotent_and_cascade_with_chat_deletion() {
        let ctx = AppCtx::test_ctx();
        let chat = create_chat(&ctx).await;
        let mut events = ctx.core.broadcast.subscribe();
        let body = r#"{"messageId":"m1","excerpt":"Draft a menu","turnTime":1234}"#;
        for _ in 0..2 {
            let response = set(State(ctx.clone()), Path(chat.id.clone()), body.into())
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
        }
        assert_eq!(
            events.try_recv().unwrap(),
            DaemonEvent::ChatBookmarksChanged {
                chat_id: chat.id.clone()
            }
        );
        assert!(events.try_recv().is_err());
        let (_, payload) =
            crate::test_support::read_json(list(State(ctx.clone()), Path(chat.id.clone())).await)
                .await
                .unwrap();
        assert_eq!(
            payload["data"],
            serde_json::json!([serde_json::from_str::<serde_json::Value>(body).unwrap()])
        );
        let later = r#"{"messageId":"m2","excerpt":"Print it","turnTime":2000}"#;
        let other = create_chat_in(&ctx, &chat.project_id).await;
        set(State(ctx.clone()), Path(other.id.clone()), later.into())
            .await
            .unwrap();
        let all = list_all(State(ctx.clone())).await.unwrap();
        let (_, payload) = crate::test_support::read_json(all).await.unwrap();
        assert_eq!(
            payload["data"],
            serde_json::json!([
                { "chatId": other.id, "messageId": "m2", "excerpt": "Print it", "turnTime": 2000 },
                { "chatId": chat.id, "messageId": "m1", "excerpt": "Draft a menu", "turnTime": 1234 },
            ])
        );
        let response = remove(State(ctx.clone()), Path((chat.id.clone(), "m1".into()))).await;
        assert_eq!(response.status(), StatusCode::OK);
        let id = chat.id.clone();
        ctx.core
            .db
            .call(move |db| {
                assert!(turn_bookmarks::list(db.connection(), &id)?.is_empty());
                Ok(())
            })
            .await
            .unwrap();
        set(State(ctx.clone()), Path(chat.id.clone()), body.into())
            .await
            .unwrap();
        ctx.core
            .db
            .call(move |db| {
                db.chats.delete(&chat.id)?;
                assert!(turn_bookmarks::list(db.connection(), &chat.id)?.is_empty());
                Ok(())
            })
            .await
            .unwrap();
    }
}
