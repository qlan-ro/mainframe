use axum::body::Bytes;
use axum::extract::State;
use axum::http::StatusCode;

use super::create;
use crate::ctx::AppCtx;
use crate::db::Db;
use crate::routes::expo_test_support::Expo;
use crate::test_support::body_json;

#[tokio::test]
async fn posting_a_notification_broadcasts_and_returns_ok() {
    let ctx = AppCtx::test_ctx();
    let mut rx = ctx.core.broadcast.subscribe();
    let body = Bytes::from(r#"{"title":"todo 12 lane","body":"pipeline:qa"}"#);

    let (status, json) = body_json(create(State(ctx), body).await).await.unwrap();
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json, serde_json::json!({ "success": true }));

    match rx.recv().await.unwrap() {
        mainframe_types::events::DaemonEvent::NotificationCreated { title, body, links } => {
            assert_eq!(title, "todo 12 lane");
            assert_eq!(body, "pipeline:qa");
            assert!(links.is_none());
        }
        other => panic!("unexpected event: {other:?}"),
    }
}

#[tokio::test]
async fn a_tap_on_the_push_opens_the_first_linked_chat() {
    let mut expo = Expo::start().await;
    let dir = tempfile::tempdir().unwrap();
    let db = Db::spawn(|| mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:")));
    let ctx = AppCtx::test_builder(db.unwrap(), dir.path().to_path_buf())
        .services(expo.services(dir.path()))
        .build()
        .unwrap();
    let ctx = std::sync::Arc::new(ctx);
    for (body, data) in [
        (
            r#"{"title":"Lane","links":{"chat_ids":["c1","c2"]}}"#,
            serde_json::json!({ "chatId": "c1" }),
        ),
        (r#"{"title":"Lane"}"#, serde_json::json!({})),
    ] {
        create(State(ctx.clone()), Bytes::from(body)).await;
        assert_eq!(expo.next().await["data"], data);
    }
}

#[tokio::test]
async fn rejects_an_empty_title() {
    let ctx = AppCtx::test_ctx();
    let body = Bytes::from(r#"{"title":"   ","body":"pipeline:qa"}"#);

    let (status, json) = body_json(create(State(ctx), body).await).await.unwrap();
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(json["success"], serde_json::json!(false));
}
