//! A lost connection drops the request's future. A change stopped there is half made.

use std::time::Duration;

use axum::extract::Request;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use tokio::sync::oneshot;
use tokio::time::timeout;

use crate::respond::ApiError;
use crate::routes::delegated_tasks::run_to_completion;

/// How long a change may go on without its client. A git network call has no
/// limit of its own, and other changes to its project wait for it.
const ALONE: Duration = Duration::from_secs(10 * 60);

/// Finishes every request that may change something, with or without its client.
pub(crate) async fn finish_changes(req: Request, next: Next) -> Response {
    if req.method().is_safe() {
        return next.run(req).await;
    }
    let (client, client_left) = oneshot::channel::<()>();
    let change = next.run(req);
    let finished = run_to_completion(async move {
        tokio::pin!(change);
        tokio::select! {
            response = &mut change => response,
            _ = client_left => timeout(ALONE, change).await.unwrap_or_else(|err| {
                ApiError::internal("finish a request without its client", err).into_response()
            }),
        }
    })
    .await;
    drop(client);
    match finished {
        Ok(response) => response,
        Err(err) => ApiError::internal("finish a request", err).into_response(),
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::process::Command;

    use axum::Router;
    use axum::body::Body;
    use axum::middleware::from_fn;
    use axum::routing::post;
    use mainframe_runtime::test_support::poll_until;
    use serde_json::json;
    use tokio::sync::mpsc;
    use tower::ServiceExt;

    use super::*;
    use crate::routes::route_test_support::{RouteClient, send_and_disconnect};
    use crate::test_support::git_fixture::ran_in_git_fixture;

    /// Holds the commit until `resume` appears, or the repository is gone.
    const PRE_COMMIT: &str = "#!/bin/sh
touch .git/underway
until [ -e .git/resume ] || [ ! -e .git/underway ]; do sleep 0.05; done
";

    #[tokio::test]
    async fn a_commit_finishes_after_its_client_disconnects() {
        let name = "a_commit_finishes_after_its_client_disconnects";
        if ran_in_git_fixture(module_path!(), name) {
            return;
        }
        let (ctx, project, repo) = crate::worktree_base_tests::project().await;
        let git = |args: &[&str]| {
            let mut command = Command::new("git");
            let output = command.args(args).current_dir(repo.path()).output();
            String::from_utf8(output.unwrap().stdout).unwrap()
        };
        git(&["config", "user.name", "Test"]);
        git(&["config", "user.email", "test@example.invalid"]);
        let folder = repo.path().join(".git");
        let hook = folder.join("hooks/pre-commit");
        fs::create_dir_all(folder.join("hooks")).unwrap();
        fs::write(&hook, PRE_COMMIT).unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(repo.path().join("notes.txt"), "mine").unwrap();

        let client = RouteClient::start(ctx).await;
        let status = format!("GET /api/projects/{project}/git/status");
        let tree_state = client.data(&status, "").await["treeState"].take();
        let body = json!({ "message": "mine", "treeState": tree_state });
        let route = format!("POST /api/projects/{project}/git/commit");
        let underway = || folder.join("underway").exists();
        send_and_disconnect(&client.ctx, &route, body, underway).await;
        fs::write(folder.join("resume"), "").unwrap();

        let committed = async || git(&["log", "-1", "--format=%s"]) == "mine\n";
        let (limit, pause) = (Duration::from_secs(10), Duration::from_millis(20));
        let committed = poll_until(limit, pause, committed).await;
        committed.expect("the commit stopped with its request");
    }

    #[tokio::test(start_paused = true)]
    async fn a_change_that_hangs_ends_some_time_after_its_client_disconnects() {
        let (started, mut change) = mpsc::unbounded_channel();
        let hang = move || async move {
            started.send(()).unwrap();
            std::future::pending::<()>().await;
        };
        let app = Router::new()
            .route("/", post(hang))
            .layer(from_fn(finish_changes));
        let request = axum::http::Request::post("/").body(Body::empty()).unwrap();
        let request = tokio::spawn(app.oneshot(request));
        change.recv().await.unwrap();
        request.abort();

        // The channel closes when the change is dropped.
        let ended = timeout(ALONE * 2, change.recv()).await;
        assert_eq!(ended, Ok(None), "the change never ended");
    }
}
