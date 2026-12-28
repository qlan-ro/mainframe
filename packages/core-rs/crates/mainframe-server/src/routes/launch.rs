//! Launch controls retain the stored scope path so deleted worktrees remain stoppable.

mod terminal;

use std::collections::HashMap;
use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use mainframe_launch::{LaunchError, parse_launch_config, preview_tunnel_label};
use serde::Deserialize;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::respond::{ApiError, fail, ok, ok_empty};
use crate::routes::git_scope::resolve_folder_scope;

/// A launch route names its chat, or the folder picked for a session not sent
/// yet. A start also says that such a session asks for it.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LaunchQuery {
    chat_id: Option<String>,
    folder: Option<String>,
    #[serde(default)]
    unsent_session: bool,
}

async fn resolve_launch_path(
    ctx: &Arc<AppCtx>,
    project_id: &str,
    query: &LaunchQuery,
    allow_missing: bool,
) -> Result<String, ApiError> {
    let chat_id = query.chat_id.as_deref();
    if let Some(folder) = query.folder.as_deref() {
        let launches = &ctx.infra.launch_registry;
        return match resolve_folder_scope(ctx, project_id, chat_id, folder).await {
            Ok(scope) => Ok(scope.path),
            Err(ApiError::BadRequest(_))
                if allow_missing
                    && chat_id.is_none()
                    && launches.get(project_id, folder).is_some() =>
            {
                Ok(folder.to_owned())
            }
            Err(error) => Err(error),
        };
    }
    match ctx.resolve_scope(project_id, chat_id).await {
        Ok(scope) => Ok(scope.path),
        Err(mainframe_services::workspace::ScopeError::WorktreeMissing(scope)) if allow_missing => {
            Ok(scope.path)
        }
        Err(error) => Err(error.into()),
    }
}

/// Parse a `.env` file into key-value pairs (`^([A-Za-z_][A-Za-z0-9_]*)=(.*)`).
/// Ignores comments and blank lines.
fn parse_dotenv(content: &str) -> HashMap<String, String> {
    let mut env = HashMap::new();
    for line in content.split('\n') {
        if let Some((key, value)) = split_dotenv_line(line) {
            env.insert(key, value);
        }
    }
    env
}

/// Match `^([A-Za-z_][A-Za-z0-9_]*)=(.*)` (no regex crate): an identifier, `=`,
/// then the (possibly empty) rest of the line.
fn split_dotenv_line(line: &str) -> Option<(String, String)> {
    let eq = line.find('=')?;
    let key = &line[..eq];
    let mut chars = key.chars();
    let first = chars.next()?;
    if !(first.is_ascii_alphabetic() || first == '_') {
        return None;
    }
    if !chars.all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    Some((key.to_string(), line[eq + 1..].to_string()))
}

/// Load the project's `.env` and merge it with the process environment (project
/// `.env` wins). A missing `.env` degrades to just the process env.
async fn load_project_env(project_path: &str) -> HashMap<String, String> {
    let mut env: HashMap<String, String> = std::env::vars().collect();
    let dotenv_path = std::path::Path::new(project_path).join(".env");
    if let Ok(content) = tokio::fs::read_to_string(&dotenv_path).await {
        env.extend(parse_dotenv(&content));
    }
    env
}

async fn get_status(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
    Query(q): Query<LaunchQuery>,
) -> Response {
    let path = match resolve_launch_path(&ctx, &project_id, &q, true).await {
        Ok(path) => path,
        Err(error) => return error.into_response(),
    };
    let manager = ctx.infra.launch_registry.get_or_create(&project_id, &path);
    let statuses = manager.get_all_statuses();

    // Include tunnel URLs for running processes, looked up under this scope's
    // own preview label so a same-named config elsewhere never answers.
    let mut tunnel_urls: HashMap<String, String> = HashMap::new();
    if let Some(tunnel_manager) = ctx.infra.launch_registry.tunnel_manager.as_ref() {
        for name in statuses.keys() {
            if let Some(url) =
                tunnel_manager.get_url(&preview_tunnel_label(&project_id, &path, name))
            {
                tunnel_urls.insert(name.clone(), url);
            }
        }
    }

    // Buffered stdout/stderr per config — a durable replay source for a client
    // whose console mounts after a fast subprocess already finished.
    let mut output_buffer = serde_json::Map::new();
    for name in statuses.keys() {
        let entries: Vec<serde_json::Value> = manager
            .get_output_buffer(name)
            .into_iter()
            .map(|e| json!({ "stream": e.stream, "data": e.data }))
            .collect();
        output_buffer.insert(name.clone(), json!(entries));
    }

    ok(json!({
        "statuses": statuses,
        "tunnelUrls": tunnel_urls,
        "effectivePath": path,
        "outputBuffer": output_buffer,
    }))
}

async fn get_configs(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
    Query(q): Query<LaunchQuery>,
) -> Response {
    let path = match resolve_launch_path(&ctx, &project_id, &q, false).await {
        Ok(path) => path,
        Err(error) => return error.into_response(),
    };
    let launch_json_path = std::path::Path::new(&path)
        .join(".mainframe")
        .join("launch.json");
    let raw = match tokio::fs::read_to_string(&launch_json_path).await {
        Ok(raw) => raw,
        // launch.json may not exist → empty list, not an error.
        Err(_) => return ok(json!([])),
    };
    let parsed: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(value) => value,
        Err(err) => {
            tracing::warn!(error = %err, "invalid launch.json");
            return ok(json!([]));
        }
    };
    let env = load_project_env(&path).await;
    match parse_launch_config(&parsed, &env) {
        Ok(config) => ok(json!(config.configurations)),
        Err(error) => fail(StatusCode::BAD_REQUEST, error.to_string()),
    }
}

async fn start(
    State(ctx): State<Arc<AppCtx>>,
    Path((project_id, name)): Path<(String, String)>,
    Query(q): Query<LaunchQuery>,
) -> Response {
    let path = match resolve_launch_path(&ctx, &project_id, &q, false).await {
        Ok(path) => path,
        Err(error) => return error.into_response(),
    };

    // Read + validate the launch config from disk — never trust the client body.
    let launch_json_path = std::path::Path::new(&path)
        .join(".mainframe")
        .join("launch.json");
    let raw = match tokio::fs::read_to_string(&launch_json_path).await {
        Ok(raw) => raw,
        Err(_) => return fail(StatusCode::NOT_FOUND, "No launch.json found for project"),
    };
    let parsed_json: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(value) => value,
        Err(err) => {
            tracing::warn!(error = %err, "invalid launch.json");
            return fail(StatusCode::BAD_REQUEST, "Invalid launch.json");
        }
    };
    let env = load_project_env(&path).await;
    let parsed = match parse_launch_config(&parsed_json, &env) {
        Ok(config) => config,
        Err(error) => return fail(StatusCode::BAD_REQUEST, error.to_string()),
    };
    let Some(config) = parsed.configurations.into_iter().find(|c| c.name == name) else {
        return fail(
            StatusCode::NOT_FOUND,
            format!("Configuration \"{name}\" not found in launch.json"),
        );
    };
    let manager = ctx.infra.launch_registry.get_or_create(&project_id, &path);
    match manager.start_for(&config, q.unsent_session).await {
        Ok(()) => ok_empty(),
        Err(err @ LaunchError::PortInUse { .. }) => fail(StatusCode::CONFLICT, err.to_string()),
        Err(err) => crate::respond::fail_internal(
            format!(
                "failed to start launch process project_id={} name={}",
                project_id, name
            ),
            &err,
            "Failed to start process",
        ),
    }
}

async fn stop(
    State(ctx): State<Arc<AppCtx>>,
    Path((project_id, name)): Path<(String, String)>,
    Query(q): Query<LaunchQuery>,
) -> Response {
    let path = match resolve_launch_path(&ctx, &project_id, &q, true).await {
        Ok(path) => path,
        Err(error) => return error.into_response(),
    };
    {
        let registry = &ctx.infra.launch_registry;
        registry.get_or_create(&project_id, &path).stop(&name).await;
    }
    ok_empty()
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/projects/{id}/launch/{name}/terminal",
            get(terminal::attach).post(terminal::write),
        )
        .route("/api/projects/{id}/launch/status", get(get_status))
        .route("/api/projects/{id}/launch/configs", get(get_configs))
        .route("/api/projects/{id}/launch/{name}/start", post(start))
        .route("/api/projects/{id}/launch/{name}/stop", post(stop))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_dotenv_skips_comments_and_blanks() {
        let env = parse_dotenv("# comment\nFOO=bar\n\nBAZ=qux=quux\nnot a line\n_UNDER=1");
        assert_eq!(env.get("FOO").map(String::as_str), Some("bar"));
        assert_eq!(env.get("BAZ").map(String::as_str), Some("qux=quux"));
        assert_eq!(env.get("_UNDER").map(String::as_str), Some("1"));
        assert_eq!(env.get("# comment"), None);
        assert_eq!(env.len(), 3);
    }

    #[test]
    fn dotenv_rejects_identifier_starting_with_digit() {
        assert_eq!(split_dotenv_line("1FOO=bar"), None);
        assert_eq!(split_dotenv_line("FO-O=bar"), None);
        assert_eq!(
            split_dotenv_line("EMPTY="),
            Some(("EMPTY".to_string(), String::new()))
        );
    }
}
