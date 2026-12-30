//! How long Claude keeps its chats, in Claude's own settings on this worker.

use axum::body::Bytes;
use axum::extract::Query;
use axum::http::StatusCode;
use axum::response::Response;
use mainframe_adapter_claude::retention::{
    LONGEST_DAYS, RetentionError, keep_days, keep_for, transcripts_folder,
};
use mainframe_services::workspace::folder_space;
use serde::Deserialize;
use serde_json::json;

use crate::respond::{ApiError, ok, ok_empty};
use crate::routes::body::parse_body;

#[derive(Deserialize)]
pub(super) struct ReadQuery {
    /// Also what the chats take, which means reading the whole folder.
    #[serde(default)]
    size: bool,
}

pub(super) async fn read(Query(query): Query<ReadQuery>) -> Result<Response, ApiError> {
    let days = keep_days().await.map_err(refused)?;
    let bytes = match query.size {
        true => folder_space(&transcripts_folder().to_string_lossy())
            .await
            .inspect_err(|error| tracing::warn!(%error, "could not measure Claude's chats"))
            .ok()
            .map(|space| space.bytes),
        false => None,
    };
    Ok(ok(json!({ "keepDays": days, "bytes": bytes })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Choice {
    keep_days: u32,
}

pub(super) async fn write(body: Bytes) -> Result<Response, ApiError> {
    let choice = parse_body::<Choice>(&body);
    let Some(days) = choice
        .map(|choice| choice.keep_days)
        .filter(|days| (1..=LONGEST_DAYS).contains(days))
    else {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "Choose from 1 day to 100 years",
        ));
    };
    keep_for(days).await.map_err(refused)?;
    Ok(ok_empty())
}

fn refused(error: RetentionError) -> ApiError {
    ApiError::Conflict(error.to_string())
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use tower::ServiceExt as _;

    async fn call(request: Request<Body>) -> (StatusCode, serde_json::Value) {
        let app = super::super::router().with_state(crate::ctx::AppCtx::test_ctx());
        let response = app.oneshot(request).await.unwrap();
        let status = response.status();
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (status, serde_json::from_slice(&body).unwrap())
    }

    async fn keep(days: u32) -> StatusCode {
        let body = serde_json::json!({ "keepDays": days }).to_string();
        let request = Request::put("/api/settings/claude-chats").body(body.into());
        call(request.unwrap()).await.0
    }

    #[tokio::test]
    async fn the_choice_lands_in_claudes_own_settings_and_reads_back() {
        if crate::test_support::git_fixture::ran_in_git_fixture(
            module_path!(),
            "the_choice_lands_in_claudes_own_settings_and_reads_back",
        ) {
            return;
        }
        let home = std::path::PathBuf::from(std::env::var_os("HOME").unwrap());
        let file = home.join(".claude/settings.json");
        let read = || async {
            let request = Request::get("/api/settings/claude-chats?size=true").body(Body::empty());
            call(request.unwrap()).await.1["data"].clone()
        };
        assert_eq!(read().await["keepDays"], 30);
        assert_eq!(keep(30).await, StatusCode::OK);
        assert!(!file.exists());

        // The settings live elsewhere and are linked, as with a dotfiles folder.
        let real = home.join("dotfiles.json");
        std::fs::write(&real, "{\n  \"model\": \"opus\"\n}\n").unwrap();
        std::fs::create_dir_all(home.join(".claude/projects/app")).unwrap();
        std::fs::write(home.join(".claude/projects/app/chat.jsonl"), "x").unwrap();
        std::os::unix::fs::symlink(&real, &file).unwrap();
        assert_eq!(keep(36_500).await, StatusCode::OK);
        assert_eq!(
            std::fs::read_to_string(&real).unwrap(),
            "{\n  \"cleanupPeriodDays\": 36500,\n  \"model\": \"opus\"\n}\n"
        );
        assert!(file.is_symlink());
        let now = read().await;
        assert_eq!(now["keepDays"], 36_500);
        assert!(now["bytes"].as_u64().unwrap() > 0);

        assert_eq!(keep(0).await, StatusCode::BAD_REQUEST);
        std::fs::write(&real, "{ broken").unwrap();
        assert_eq!(keep(365).await, StatusCode::CONFLICT);
        assert_eq!(std::fs::read_to_string(&real).unwrap(), "{ broken");
    }
}
