//! Messages the orchestration MCP server holds for a busy chat (`chat_send`
//! in queue mode, task results owed to a parent). The target's
//! `Chat.agentOutbox` lists them; the user can cancel one before delivery.
//!
//! - `DELETE /api/chats/{id}/agent-outbox/{entryId}` cancels one (404 when it
//!   is gone, e.g. already delivered).
//! - `POST /api/chats/{id}/agent-outbox/{entryId}` retries task results
//!   (409 when the selected result is still queued).

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::delete;

use mainframe_orchestration::input::check_id;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok_empty};

async fn cancel(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat_id, entry_id)): Path<(String, String)>,
) -> Response {
    if check_id("chatId", &chat_id).is_err() || check_id("entryId", &entry_id).is_err() {
        return fail(StatusCode::BAD_REQUEST, "Invalid id");
    }
    let service = &ctx.chat.orchestration;
    if service.cancel_outbox_entry(&chat_id, &entry_id).await {
        ok_empty()
    } else {
        fail(StatusCode::NOT_FOUND, "No such pending message")
    }
}

async fn retry(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat_id, entry_id)): Path<(String, String)>,
) -> Response {
    if check_id("chatId", &chat_id).is_err() || check_id("entryId", &entry_id).is_err() {
        return fail(StatusCode::BAD_REQUEST, "Invalid id");
    }
    match ctx
        .chat
        .orchestration
        .retry_task_delivery(&chat_id, &entry_id)
        .await
    {
        Some(true) => ok_empty(),
        Some(false) => fail(StatusCode::CONFLICT, "Task result is still queued"),
        None => fail(StatusCode::NOT_FOUND, "No such pending task result"),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route(
        "/api/chats/{id}/agent-outbox/{entry_id}",
        delete(cancel).post(retry),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn retry_validates_ids_and_answers_404_for_a_missing_result() {
        let ctx = AppCtx::test_ctx();
        for (chat_id, expected) in [
            ("../x", StatusCode::BAD_REQUEST),
            ("chat1", StatusCode::NOT_FOUND),
        ] {
            let response = retry(
                State(Arc::clone(&ctx)),
                Path((chat_id.into(), "ob1".into())),
            )
            .await;
            assert_eq!(response.status(), expected);
        }
    }

    #[tokio::test]
    async fn retry_reports_conflict_until_the_result_can_leave_the_outbox() {
        use mainframe_types::chat::ChatStatus;
        use mainframe_types::chat_patch::ChatPatch;

        let ctx = AppCtx::test_ctx();
        let parent = seed_result(&ctx).await;
        let orchestration = &ctx.chat.orchestration;
        orchestration.reconcile_boot().await;
        let entry = orchestration.agent_outbox(&parent).remove(0);
        let path = (parent.clone(), entry.entry_id);
        let response = retry(State(Arc::clone(&ctx)), Path(path.clone())).await;
        assert_eq!(response.status(), StatusCode::CONFLICT);

        ctx.core
            .db
            .call(move |db| {
                db.chats.update(
                    &parent,
                    &ChatPatch {
                        status: Some(ChatStatus::Active),
                        ..Default::default()
                    },
                )
            })
            .await
            .unwrap();
        let response = retry(State(Arc::clone(&ctx)), Path(path.clone())).await;
        assert_eq!(response.status(), StatusCode::OK);
        assert!(orchestration.agent_outbox(&path.0).is_empty());
    }

    async fn seed_result(ctx: &AppCtx) -> String {
        use mainframe_types::chat::{ChatStatus, NewChat};
        use mainframe_types::chat_patch::ChatPatch;
        use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskRole, TaskStatus};

        ctx.core
            .db
            .call(|db| {
                let project = db.projects.create("/tmp/task-retry-fixture", None)?;
                let settings = NewChat {
                    project_id: project.id,
                    adapter_id: "fixture".into(),
                    ..Default::default()
                };
                let parent = db.chats.create(&settings)?;
                let child = db.chats.create(&settings)?;
                db.chats.update(
                    &parent.id,
                    &ChatPatch {
                        status: Some(ChatStatus::Archived),
                        ..Default::default()
                    },
                )?;
                let now = mainframe_types::time::now_iso8601();
                db.delegated_tasks.insert(&DelegatedTask {
                    id: "fixture-result".into(),
                    parent_chat_id: parent.id.clone(),
                    child_chat_id: child.id,
                    client_request_id: None,
                    title: None,
                    role: TaskRole::Review,
                    status: TaskStatus::Completed,
                    depth: 1,
                    summary: Some("Fixture complete".into()),
                    error: None,
                    cancel_reason: None,
                    delivery: TaskDelivery::Owed,
                    created_at: now.clone(),
                    updated_at: now.clone(),
                    completed_at: Some(now),
                })?;
                Ok(parent.id)
            })
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn cancel_validates_ids_and_answers_404_for_a_missing_entry() {
        let ctx = AppCtx::test_ctx();
        let bad = cancel(
            State(Arc::clone(&ctx)),
            Path(("../x".to_string(), "ob1".to_string())),
        )
        .await;
        assert_eq!(bad.status(), StatusCode::BAD_REQUEST);
        let missing = cancel(
            State(Arc::clone(&ctx)),
            Path(("chat1".to_string(), "ob1".to_string())),
        )
        .await;
        assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    }
}
