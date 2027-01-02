//! The CRUD, move and start-session handlers. Each handler validates the body,
//! writes through `repo` (which stamps the GitHub touch map in the same
//! transaction), and answers with the re-read row so the response is exactly
//! what was persisted.

use std::collections::HashMap;
use std::sync::Arc;

use axum::extract::{Json, Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use mainframe_types::ids::is_request_id;
use mainframe_types::task_key::todo_key;
use mainframe_types::time::now_iso8601;
use serde_json::{Value, json};

use super::input::{CreateTodo, MoveTodo, PatchTodo};
use super::repo;
use super::respond::{bad_request, json_response, not_found, server_error};
use super::types::{Todo, TodoStatus};
use crate::PluginError;
use crate::chat_service::CreateChatArgs;
use crate::context::{NotifyOptions, PluginContext};
use crate::todos_github::store::{Pair, PairState, read_pair_by_todo};

pub(super) async fn get_todos(
    State(ctx): State<Arc<PluginContext>>,
    Query(params): Query<HashMap<String, String>>,
) -> Response {
    let Some(project_id) = params.get("projectId") else {
        return bad_request("projectId required");
    };
    match repo::list(&ctx, project_id).await {
        Ok(todos) => json_response(StatusCode::OK, json!({ "todos": todos })),
        Err(err) => server_error(err),
    }
}

pub(crate) async fn post_todo(
    State(ctx): State<Arc<PluginContext>>,
    Json(body): Json<Value>,
) -> Response {
    let Some(input) = CreateTodo::parse(body) else {
        return bad_request("Invalid input");
    };
    let now = now_iso8601();
    let id = nanoid::nanoid!();
    match repo::insert(&ctx, &id, input, &now).await {
        Ok((todo, true)) => json_response(StatusCode::CREATED, json!({ "todo": todo })),
        Ok((todo, false)) => json_response(StatusCode::OK, json!({ "todo": todo })),
        Err(err) => server_error(err),
    }
}

const NOT_DONE: &str = "Only a done task can say why it was closed";

fn may_have_reason(status: &TodoStatus, patch: &PatchTodo) -> bool {
    *status == TodoStatus::Done || patch.resolution.iter().flatten().next().is_none()
}

pub(crate) async fn patch_todo(
    State(ctx): State<Arc<PluginContext>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Response {
    let existing = match repo::fetch(&ctx, &id).await {
        Ok(Some(todo)) => todo,
        Ok(None) => return not_found(),
        Err(err) => return server_error(err),
    };
    let Some(patch) = PatchTodo::parse(&body) else {
        return bad_request("Invalid input");
    };
    if !may_have_reason(patch.status.as_ref().unwrap_or(&existing.status), &patch) {
        return bad_request(NOT_DONE);
    }
    let now = now_iso8601();
    match repo::update(&ctx, &existing, &patch, &now).await {
        Ok(true) => {}
        Ok(false) => {
            return json_response(StatusCode::CONFLICT, json!({"error": "The task changed."}));
        }
        Err(err) => return server_error(err),
    }
    let updated = match repo::fetch(&ctx, &id).await {
        Ok(Some(todo)) => todo,
        Ok(None) => return not_found(),
        Err(err) => return server_error(err),
    };
    if let Some(status) = &patch.status
        && *status != existing.status
    {
        ctx.ui
            .notify(NotifyOptions {
                title: format!("#{} {}", updated.number, updated.title),
                body: format!("Moved to {}", status.label()),
                level: Some("success".to_string()),
            })
            .await;
        if let Err(err) = warn_open_dependencies(&ctx, &updated).await {
            return server_error(err);
        }
    }
    json_response(StatusCode::OK, json!({ "todo": updated }))
}

pub(crate) async fn move_todo(
    State(ctx): State<Arc<PluginContext>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Response {
    let Some(MoveTodo { status, resolution }) = MoveTodo::parse(body) else {
        return bad_request("Invalid status");
    };
    let patch = PatchTodo {
        status: Some(status.clone()),
        resolution,
        ..Default::default()
    };
    if !may_have_reason(&status, &patch) {
        return bad_request(NOT_DONE);
    }
    let previous = match repo::fetch(&ctx, &id).await {
        Ok(Some(todo)) => todo,
        Ok(None) => return not_found(),
        Err(err) => return server_error(err),
    };
    let now = now_iso8601();
    if let Err(err) = repo::update(&ctx, &previous, &patch, &now).await {
        return server_error(err);
    }
    let todo = match repo::fetch(&ctx, &id).await {
        Ok(Some(todo)) => todo,
        Ok(None) => return not_found(),
        Err(err) => return server_error(err),
    };
    if let Err(err) = warn_open_dependencies(&ctx, &todo).await {
        return server_error(err);
    }
    json_response(StatusCode::OK, json!({ "todo": todo }))
}

/// Closing a todo whose dependencies are still open raises a warning
/// notification; the move itself is never blocked.
async fn warn_open_dependencies(ctx: &PluginContext, todo: &Todo) -> Result<(), PluginError> {
    if todo.status != TodoStatus::Done || todo.dependencies.is_empty() {
        return Ok(());
    }
    let open = repo::dependencies(ctx, todo)
        .await?
        .into_iter()
        .filter(|dependency| dependency.status != TodoStatus::Done)
        .map(|dependency| format!("#{} {}", dependency.number, dependency.title))
        .collect::<Vec<_>>();
    if !open.is_empty() {
        ctx.ui
            .notify(NotifyOptions {
                title: format!("#{} {} has open dependencies", todo.number, todo.title),
                body: open.join(", "),
                level: Some("warning".to_string()),
            })
            .await;
    }
    Ok(())
}

pub(crate) async fn delete_todo(
    State(ctx): State<Arc<PluginContext>>,
    Path(id): Path<String>,
) -> Response {
    // Files first: while the todo is still listed, a failed delete can be retried.
    let deleted = async {
        ctx.attachments()?.delete_all(&id).await?;
        repo::delete(&ctx, &id).await
    };
    match deleted.await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(err) => server_error(err),
    }
}

pub(super) async fn start_session(
    State(ctx): State<Arc<PluginContext>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Response {
    let todo = match repo::fetch(&ctx, &id).await {
        Ok(Some(todo)) => todo,
        Ok(None) => return not_found(),
        Err(err) => return server_error(err),
    };
    let Some(project_id) = body.get("projectId").and_then(Value::as_str) else {
        return bad_request("projectId required");
    };
    let request_id = body.get("requestId").and_then(Value::as_str);
    if !request_id.is_none_or(is_request_id) {
        return bad_request("requestId must have 1 to 128 characters");
    }
    if !ctx.chats.can_create_chat() {
        return json_response(
            StatusCode::FORBIDDEN,
            json!({ "error": "chat:create capability required" }),
        );
    }
    let dependencies = match repo::dependencies(&ctx, &todo).await {
        Ok(dependencies) => dependencies,
        Err(err) => return server_error(err),
    };
    let issue = match read_pair_by_todo(&ctx, &todo.id).await {
        Ok(pair) => pair.filter(|pair| pair.pair_state != PairState::RemotelyUnlinked),
        Err(err) => return server_error(err),
    };
    let args = CreateChatArgs {
        project_id: project_id.to_string(),
        task_key: Some(todo_key(&todo.id)),
        request_id: request_id.map(str::to_owned),
        ..Default::default()
    };
    match ctx.chats.create_chat(args).await {
        Ok(chat_id) => json_response(
            StatusCode::OK,
            json!({
                "chatId": chat_id,
                "initialMessage": build_initial_message(&todo, &dependencies, issue.as_ref()),
            }),
        ),
        Err(err) => server_error(err),
    }
}

/// The first chat message for a todo: heading, metadata line, optional
/// milestone and dependency lines, then the body under `## Description`. On
/// GitHub a task's own number names something else, so one with an issue goes
/// by the issue's.
fn build_initial_message(todo: &Todo, dependencies: &[Todo], issue: Option<&Pair>) -> String {
    let labels = if todo.labels.is_empty() {
        "none".to_string()
    } else {
        todo.labels.join(", ")
    };
    let mut lines = match issue {
        Some(issue) => vec![
            format!("**GitHub issue #{}: {}**", issue.issue_number, todo.title),
            issue.issue_url.clone(),
        ],
        None => vec![format!("**#{} {}**", todo.number, todo.title)],
    };
    lines.push(format!(
        "Type: {} | Priority: {} | Labels: {}",
        capitalize(todo.type_field.as_str()),
        capitalize(todo.priority.as_str()),
        labels
    ));
    if let Some(milestone) = todo.milestone.as_deref().filter(|name| !name.is_empty()) {
        lines.push(format!("Milestone: {milestone}"));
    }
    if !dependencies.is_empty() {
        let mark = if issue.is_some() {
            "Mainframe task "
        } else {
            "#"
        };
        let summary = dependencies
            .iter()
            .map(|d| format!("{mark}{} {} ({})", d.number, d.title, d.status.as_str()))
            .collect::<Vec<_>>()
            .join(", ");
        lines.push(format!("Dependencies: {summary}"));
    }
    if !todo.body.is_empty() {
        lines.push(String::new());
        lines.push("## Description".to_string());
        lines.push(todo.body.clone());
    }
    if let Some(source) = &todo.source {
        lines.push(String::new());
        lines.push(source.line());
    }
    lines.join("\n")
}

fn capitalize(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}
