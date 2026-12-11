//! Messages the orchestration MCP server holds for a busy chat (`chat_send`
//! in queue mode, task results owed to a parent). The target's
//! `Chat.agentOutbox` lists them; the user can cancel one before delivery.
//!
//! - `DELETE /api/chats/{id}/agent-outbox/{entryId}` cancels one (404 when it
//!   is gone, e.g. already delivered).
//! - `POST /api/chats/{id}/agent-outbox/{entryId}` retries task results,
//!   held here or in the chat's queue (409 when the selected result is
//!   still queued, 503 when its parent chat cannot start).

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
    let orchestration = &ctx.chat.orchestration;
    let retried = match orchestration.retry_task_delivery(&chat_id, &entry_id).await {
        Some(retried) => Ok(Some(retried)),
        None => {
            let chats = &ctx.chat.chat_manager;
            chats.retry_queued_task_result(&chat_id, &entry_id).await
        }
    };
    match retried {
        Ok(Some(true)) => ok_empty(),
        Ok(Some(false)) => fail(StatusCode::CONFLICT, "Task result is still queued"),
        Ok(None) => fail(StatusCode::NOT_FOUND, "No such pending task result"),
        Err(mainframe_chat::chat_manager::SendError::NotRunning(_)) => fail(
            StatusCode::SERVICE_UNAVAILABLE,
            "The chat could not start; the task result stays queued",
        ),
        Err(err) => crate::respond::fail_internal(
            format!("task result retry failed chat_id={chat_id}"),
            &err,
            err.to_string(),
        ),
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
    use crate::routes::route_test_support::{RouteClient, new_chat};
    use mainframe_types::chat::ChatStatus;
    use mainframe_types::chat_patch::ChatPatch;
    use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskRole, TaskStatus};

    async fn set_status(ctx: &AppCtx, chat_id: &str, status: ChatStatus) {
        let id = chat_id.to_string();
        let patch = ChatPatch {
            status: Some(status),
            ..Default::default()
        };
        let update = ctx.core.db.call(move |db| db.chats.update(&id, &patch));
        update.await.unwrap();
    }

    /// A parent owed the result of a completed child task.
    async fn seed_owed_result(ctx: &AppCtx) -> String {
        let seed = ctx.core.db.call(|db| {
            let project = db.projects.create("/tmp/task-retry-fixture", None)?;
            let parent = db.chats.create(&new_chat(&project.id))?;
            let child = db.chats.create(&new_chat(&project.id))?;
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
                effort: None,
            })?;
            Ok(parent.id)
        });
        seed.await.unwrap()
    }

    #[tokio::test]
    async fn retry_reaches_a_result_in_the_outbox_then_in_the_chats_queue() {
        let client = RouteClient::start(AppCtx::test_ctx()).await;
        let parent = seed_owed_result(&client.ctx).await;
        set_status(&client.ctx, &parent, ChatStatus::Archived).await;
        let orchestration = &client.ctx.chat.orchestration;
        orchestration.reconcile_boot().await;
        let entry = orchestration.agent_outbox(&parent).remove(0).entry_id;
        let route = format!("POST /api/chats/{parent}/agent-outbox/{entry}");
        let queued = format!("{route} | | Task result is still queued");
        client.assert_refused(409, &queued).await;

        set_status(&client.ctx, &parent, ChatStatus::Active).await;
        client.data(&route, "").await;
        assert!(orchestration.agent_outbox(&parent).is_empty());

        // Now in the parent's queue, owed to it until its provider takes it;
        // a parent that cannot start keeps it there to retry.
        let (queued, task) = queued_result(&client.ctx, &parent).await;
        assert_eq!(task, TaskDelivery::Queued);
        let unstartable = format!(
            "POST /api/chats/{parent}/agent-outbox/{queued} | | The chat could not start; the task result stays queued"
        );
        client.assert_refused(503, &unstartable).await;
        assert_eq!(queued_result(&client.ctx, &parent).await, (queued, task));
        let missing = format!(
            "POST /api/chats/{parent}/agent-outbox/missing | | No such pending task result"
        );
        client.assert_refused(404, &missing).await;
    }

    async fn queued_result(ctx: &AppCtx, parent: &str) -> (String, TaskDelivery) {
        let parent = parent.to_owned();
        let read = ctx.core.db.call(move |db| {
            let queue = mainframe_db::idle_compaction_queue::list(db.connection(), &parent)?;
            let task = db.delegated_tasks.get("fixture-result")?.unwrap();
            Ok((queue[0].uuid.clone(), task.delivery))
        });
        read.await.unwrap()
    }
}
