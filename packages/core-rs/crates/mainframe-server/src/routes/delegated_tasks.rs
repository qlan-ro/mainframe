use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;
use mainframe_orchestration::input::check_id;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok_empty};

async fn cancel(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat_id, task_id)): Path<(String, String)>,
) -> Response {
    if check_id("chatId", &chat_id).is_err() || check_id("taskId", &task_id).is_err() {
        return fail(StatusCode::BAD_REQUEST, "Invalid id");
    }
    let outcome = run_to_completion({
        let chat_id = chat_id.clone();
        let task_id = task_id.clone();
        async move {
            ctx.chat
                .orchestration
                .cancel_task_for_parent(&chat_id, &task_id)
                .await
        }
    })
    .await;
    let outcome = match outcome {
        Ok(outcome) => outcome,
        Err(err) => {
            tracing::error!(chat_id, task_id, error = %err, "Cancellation task failed");
            return fail(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not cancel the task",
            );
        }
    };
    match outcome {
        Ok(true) => ok_empty(),
        Ok(false) => fail(StatusCode::NOT_FOUND, "Task not found for this chat"),
        Err(err) => {
            tracing::error!(chat_id, task_id, error = %err, "failed to cancel a delegated task");
            fail(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not cancel the task",
            )
        }
    }
}

pub(super) async fn run_to_completion<F>(operation: F) -> Result<F::Output, tokio::task::JoinError>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    tokio::spawn(operation).await
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route(
        "/api/chats/{chatId}/delegated-tasks/{taskId}/cancel",
        post(cancel),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn operation_finishes_after_the_request_is_aborted() {
        use tokio::sync::oneshot;
        let (started, wait_started) = oneshot::channel();
        let (resume, wait_resume) = oneshot::channel();
        let (finished, wait_finished) = oneshot::channel();
        let request = tokio::spawn(run_to_completion(async move {
            started.send(()).unwrap();
            wait_resume.await.unwrap();
            finished.send(()).unwrap();
        }));

        wait_started.await.unwrap();
        request.abort();
        assert!(request.await.unwrap_err().is_cancelled());
        resume.send(()).unwrap();
        wait_finished.await.unwrap();
    }

    #[tokio::test]
    async fn cancel_rejects_invalid_and_unowned_ids() {
        let ctx = AppCtx::test_ctx();
        let invalid = cancel(
            State(Arc::clone(&ctx)),
            Path(("../chat".into(), "task".into())),
        )
        .await;
        assert_eq!(invalid.status(), StatusCode::BAD_REQUEST);
        let missing = cancel(State(ctx), Path(("chat".into(), "task".into()))).await;
        assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    }
}
