//! Project registry CRUD.
//!

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Json, Response};
use axum::routing::get;
use serde::Deserialize;
use serde_json::json;

use mainframe_db::DbError;
use mainframe_services::workspace::worktree::is_directory_present_async;
use mainframe_types::chat::{Project, ProjectKind};

use mainframe_chat::chat_manager::RemoveProjectError;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok, ok_empty};
use crate::routes::body::parse_body;

#[derive(Deserialize)]
struct CreateProjectBody {
    path: String,
    name: Option<String>,
}

async fn list(State(ctx): State<Arc<AppCtx>>) -> Response {
    match ctx.core.db.call(|db| db.projects.list()).await {
        Ok(mut projects) => {
            for project in &mut projects {
                stamp_availability(project).await;
            }
            ok(projects)
        }
        Err(err) => crate::async_err::internal_error("list projects", &err),
    }
}

async fn get_one(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    match ctx.core.db.call(move |db| db.projects.get(&id)).await {
        Ok(Some(mut project)) => {
            stamp_availability(&mut project).await;
            ok(project)
        }
        Ok(None) => crate::respond::ApiError::project_not_found().into_response(),
        Err(err) => crate::async_err::internal_error("get project", &err),
    }
}

async fn stamp_availability(project: &mut Project) {
    // Derived per response; never persisted.
    project.available = Some(is_directory_present_async(&project.path).await);
    let git = std::path::Path::new(&project.path).join(".git");
    project.git = Some(tokio::fs::try_exists(git).await.unwrap_or(false));
}

/// Agents and language servers report real paths, so a project never keeps a link's.
pub(super) async fn real_path(path: &str) -> String {
    match tokio::fs::canonicalize(path).await {
        Ok(real) => real.to_string_lossy().into_owned(),
        Err(_) => path.to_owned(), // expected: a project may name a folder that is not there yet
    }
}

/// The project of the folder `real`, also when it was registered through a link.
pub(super) async fn registered_at(ctx: &AppCtx, real: &str) -> Result<Option<Project>, DbError> {
    let path = real.to_owned();
    let (exact, projects) = ctx
        .core
        .db
        .call(move |db| Ok((db.projects.get_by_path(&path)?, db.projects.list()?)))
        .await?;
    if exact.is_some() {
        return Ok(exact);
    }
    for project in projects {
        if project.kind == ProjectKind::Path && real_path(&project.path).await == real {
            return Ok(Some(project));
        }
    }
    Ok(None)
}

/// A folder removed while it was registered through a link is added again under its real path.
async fn resolve_removed_paths(ctx: &AppCtx) -> Result<(), DbError> {
    let db = &ctx.core.db;
    for path in db.call(|db| db.projects.removed_paths()).await? {
        let real = real_path(&path).await;
        if real != path {
            db.call(move |db| db.projects.set_removed_path(&path, &real))
                .await?;
        }
    }
    Ok(())
}

/// Registers the folder `real`, which no project has yet.
pub(super) async fn add(
    ctx: &AppCtx,
    real: String,
    name: Option<String>,
) -> Result<Project, DbError> {
    resolve_removed_paths(ctx).await?;
    ctx.core
        .db
        .call(move |db| db.projects.create(&real, name.as_deref()))
        .await
}

fn folder_name(path: &str) -> Option<String> {
    let name = std::path::Path::new(path).file_name()?;
    Some(name.to_string_lossy().into_owned())
}

async fn create(State(ctx): State<Arc<AppCtx>>, body: Bytes) -> Response {
    let Some(parsed): Option<CreateProjectBody> = parse_body(&body) else {
        return fail(
            StatusCode::BAD_REQUEST,
            "Invalid input: expected string, received undefined",
        );
    };
    if parsed.path.is_empty() {
        return fail(
            StatusCode::BAD_REQUEST,
            "Too small: expected string to have >=1 characters",
        );
    }

    let path = real_path(&parsed.path).await;
    let existing = match registered_at(&ctx, &path).await {
        Ok(existing) => existing,
        Err(err) => return crate::async_err::internal_error("lookup project by path", &err),
    };
    if let Some(existing) = existing {
        return (
            StatusCode::CONFLICT,
            Json(json!({
                "success": false,
                "error": "Project already registered",
                "data": existing,
            })),
        )
            .into_response();
    }

    let name = parsed
        .name
        .filter(|name| !name.is_empty())
        .or_else(|| folder_name(&parsed.path));
    match add(&ctx, path, name).await {
        Ok(project) => ok(project),
        Err(err) => crate::async_err::internal_error("create project", &err),
    }
}

/// `ChatManager::remove_project`'s result → the route envelope. Split out
/// because the route harness cannot build a ChatManager to reach the Err arm.
fn removal_response(result: Result<(), RemoveProjectError>) -> Response {
    match result {
        Ok(()) => ok_empty(),
        Err(err) => crate::respond::fail_with(&err),
    }
}

/// The folders a project's sessions ran in, and their transcripts.
async fn session_places(ctx: &AppCtx, id: &str) -> Result<(Vec<String>, Vec<String>), DbError> {
    let id = id.to_owned();
    let read = move |db: &mainframe_db::DatabaseManager| {
        let mut cwds: Vec<_> = db
            .projects
            .get(&id)?
            .map(|project| project.path)
            .into_iter()
            .collect();
        let mut transcripts = Vec::new();
        for chat in db.chats.list(&id)? {
            cwds.extend(chat.directory_override().map(str::to_owned));
            transcripts.extend(chat.session_file_path);
        }
        Ok((cwds, transcripts))
    };
    ctx.core.db.call(read).await
}

async fn remove(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let places = session_places(&ctx, &id).await;
    let removed = ctx.chat.chat_manager.remove_project(&id).await;
    if removed.is_ok() {
        match places {
            Ok((cwds, transcripts)) => {
                for adapter in ctx.core.adapter_registry.get_all() {
                    adapter
                        .forget_sessions(cwds.clone(), transcripts.clone())
                        .await;
                }
            }
            Err(error) => {
                tracing::warn!(project_id = id, %error, "removed project keeps its session lists")
            }
        }
        ctx.infra.launch_registry.stop_project(&id).await;
        if let Err(error) = resolve_removed_paths(&ctx).await {
            tracing::warn!(project_id = id, %error, "removed project keeps its linked path");
        }
    }
    removal_response(removed)
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/projects", get(list).post(create))
        .route("/api/projects/{id}", get(get_one).delete(remove))
        .merge(super::projects_named::router())
        .merge(super::project_cloud_link::router())
        .merge(super::project_place::router())
}

#[cfg(test)]
#[path = "projects_tests.rs"]
mod tests;
