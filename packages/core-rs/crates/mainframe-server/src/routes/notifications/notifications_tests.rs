use axum::body::Bytes;
use axum::extract::State;
use axum::http::StatusCode;

use super::create;
use crate::ctx::AppCtx;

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
async fn rejects_an_empty_title() {
    let ctx = AppCtx::test_ctx();
    let body = Bytes::from(r#"{"title":"   ","body":"pipeline:qa"}"#);

    let (status, json) = body_json(create(State(ctx), body).await).await.unwrap();
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(json["success"], serde_json::json!(false));
}
