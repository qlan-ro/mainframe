use super::*;

use crate::test_support::read_json as read;

#[tokio::test]
async fn update_config_rejects_a_project_id_field_400() {
    let ctx = AppCtx::test_ctx();
    let resp = update_config(
        State(ctx.clone()),
        Path("nope".into()),
        axum::body::Bytes::from(r#"{"projectId":"other-project"}"#),
    )
    .await;
    let (status, body) = read(resp).await.unwrap();
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"], "projectId cannot be changed");
}

#[tokio::test]
async fn update_config_rejects_a_null_project_id_field_400() {
    // The refusal is keyed on the field's PRESENCE, not its value —
    // an explicit `null` still counts.
    let ctx = AppCtx::test_ctx();
    let resp = update_config(
        State(ctx.clone()),
        Path("nope".into()),
        axum::body::Bytes::from(r#"{"projectId":null}"#),
    )
    .await;
    assert_eq!(read(resp).await.unwrap().0, StatusCode::BAD_REQUEST);
}

#[test]
fn update_chat_config_body_accepts_auto() {
    let body = parse_body::<UpdateChatConfigBody>(&axum::body::Bytes::from(
        r#"{"permissionMode":"auto"}"#,
    ));
    assert!(matches!(
        body.and_then(|b| b.permission_mode),
        Some(ExecutionMode::Auto)
    ));
}

#[test]
fn update_chat_config_body_rejects_unknown_mode() {
    let body = parse_body::<UpdateChatConfigBody>(&axum::body::Bytes::from(
        r#"{"permissionMode":"turbo"}"#,
    ));
    assert!(body.is_none());
}

#[tokio::test]
async fn interrupt_missing_chat_404() {
    let ctx = AppCtx::test_ctx();
    let (status, body) = read(interrupt(State(ctx.clone()), Path("nope".into())).await)
        .await
        .unwrap();
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "Chat not found");
}

#[tokio::test]
async fn queue_edit_rejects_empty_content_400() {
    let ctx = AppCtx::test_ctx();
    let resp = queue_edit(
        State(ctx.clone()),
        Path(("c".into(), "m".into())),
        axum::body::Bytes::from(r#"{"content":""}"#),
    )
    .await;
    assert_eq!(read(resp).await.unwrap().0, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn queue_edit_returns_conflict_for_missing_row() {
    let ctx = AppCtx::test_ctx();
    let chat = ctx
        .core
        .db
        .call(|db| {
            let project = db.projects.create("/tmp/queue-edit-conflict", None)?;
            db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".into(),
                ..Default::default()
            })
        })
        .await
        .unwrap();
    let response = queue_edit(
        State(ctx),
        Path((chat.id, "removed".into())),
        Bytes::from_static(br#"{"content":"replacement"}"#),
    )
    .await;
    let (status, body) = read(response).await.unwrap();
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body, serde_json::json!({"code":"queued_message_gone"}));
}

#[tokio::test]
async fn queue_cancel_of_a_missing_row_says_it_was_not_found() {
    let ctx = AppCtx::test_ctx();
    let chat = ctx
        .core
        .db
        .call(|db| {
            let project = db.projects.create("/tmp/queue-cancel-missing", None)?;
            db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".into(),
                ..Default::default()
            })
        })
        .await
        .unwrap();
    let response = queue_cancel(State(ctx), Path((chat.id, "missing".into()))).await;
    let (status, body) = read(response).await.unwrap();
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["data"],
        serde_json::json!({"cancelled": false, "reason": "not_found"})
    );
}

#[test]
fn queue_cancel_body_names_the_reason_only_when_not_cancelled() {
    use mainframe_chat::chat_manager::QueuedCancel;
    assert_eq!(
        queue_cancel_body(QueuedCancel::Cancelled),
        serde_json::json!({"cancelled": true})
    );
    assert_eq!(
        queue_cancel_body(QueuedCancel::Sent),
        serde_json::json!({"cancelled": false, "reason": "sent"})
    );
    assert_eq!(
        queue_cancel_body(QueuedCancel::Unknown),
        serde_json::json!({"cancelled": false, "reason": "unknown"})
    );
}

#[tokio::test]
async fn queue_send_now_requires_the_clicked_message_id() {
    let ctx = AppCtx::test_ctx();
    let resp = queue_send_now(State(ctx), Path("c".into()), Bytes::from_static(b"{}")).await;
    assert_eq!(read(resp).await.unwrap().0, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn queue_send_now_refuses_a_row_that_is_not_held() {
    let ctx = AppCtx::test_ctx();
    let chat = ctx
        .core
        .db
        .call(|db| {
            let project = db.projects.create("/tmp/queue-send-now-stale", None)?;
            db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".into(),
                ..Default::default()
            })
        })
        .await
        .unwrap();
    let response = queue_send_now(
        State(ctx),
        Path(chat.id),
        Bytes::from_static(br#"{"messageId":"stale"}"#),
    )
    .await;
    assert_eq!(read(response).await.unwrap().0, StatusCode::CONFLICT);
}
