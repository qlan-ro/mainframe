//! Named projects (`POST /api/projects/named`) and their ordered folder links
//! (`GET|PUT /api/projects/{id}/folders`). Links never create or delete files
//! in a linked folder.

use std::path::PathBuf;
use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Json, Response};
use axum::routing::{get, post};
use serde::Deserialize;
use serde_json::json;

use mainframe_db::NewNamedProject;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok};
use crate::routes::body::parse_body;
use crate::routes::project_folders::{managed_dir_name, managed_root, validate_folders};

#[derive(Deserialize)]
struct CreateNamedBody {
    name: String,
    #[serde(default)]
    folders: Vec<String>,
}

#[derive(Deserialize)]
struct FoldersBody {
    folders: Vec<String>,
}

async fn ensure_dir(path: &str) -> Result<(), Response> {
    tokio::fs::create_dir_all(path)
        .await
        .map_err(|err| crate::async_err::internal_error("create project directory", &err))
}

async fn create_named(State(ctx): State<Arc<AppCtx>>, body: Bytes) -> Response {
    let Some(parsed): Option<CreateNamedBody> = parse_body(&body) else {
        return fail(
            StatusCode::BAD_REQUEST,
            "Expected a name and optional folders",
        );
    };
    let name = parsed.name.trim().to_string();
    if name.is_empty() {
        return fail(StatusCode::BAD_REQUEST, "A project needs a name");
    }
    let folders = match validate_folders(parsed.folders).await {
        Ok(folders) => folders,
        Err(err) => return fail(StatusCode::BAD_REQUEST, err.to_string()),
    };
    let id = nanoid::nanoid!();
    let root = managed_root(&ctx.core.data_dir, dirs::home_dir().as_deref());
    let managed: PathBuf = root.join(managed_dir_name(&name, &id));
    let managed = managed.to_string_lossy().into_owned();
    if folders.is_empty()
        && let Err(response) = ensure_dir(&managed).await
    {
        return response;
    }
    let created = ctx
        .core
        .db
        .call(move |db| {
            db.projects.create_named(&NewNamedProject {
                id: &id,
                name: &name,
                managed_path: &managed,
                folders: &folders,
            })
        })
        .await;
    match created {
        Ok(project) => ok(project),
        Err(err) => crate::async_err::internal_error("create named project", &err),
    }
}

async fn get_folders(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    if let Err(err) = ctx.require_project(&id).await {
        return err.into_response();
    }
    match ctx.core.db.call(move |db| db.projects.folders(&id)).await {
        Ok(folders) => ok(folders),
        Err(err) => crate::async_err::internal_error("list project folders", &err),
    }
}

/// Refuses while a chat runs in the project directory itself; a worktree chat
/// keeps its own directory whatever the project's links are.
pub(super) async fn refuse_moving_running_chats(
    ctx: &AppCtx,
    project_id: &str,
) -> Result<(), Response> {
    let pid = project_id.to_string();
    let chats = ctx
        .core
        .db
        .call(move |db| db.chats.list(&pid))
        .await
        .map_err(|err| crate::async_err::internal_error("list project chats", &err))?;
    let manager = &ctx.chat.chat_manager;
    let running: Vec<String> = chats
        .into_iter()
        .filter(|chat| {
            chat.worktree_path.is_none() && manager.is_chat_starting_or_running(&chat.id)
        })
        .map(|chat| chat.id)
        .collect();
    if running.is_empty() {
        return Ok(());
    }
    let error = "Stop this project's running sessions before changing its working folder";
    let body = json!({ "success": false, "error": error, "data": { "runningChatIds": running } });
    Err((StatusCode::CONFLICT, Json(body)).into_response())
}

async fn managed_path_of(ctx: &AppCtx, project_id: &str) -> Result<String, Response> {
    let pid = project_id.to_string();
    match ctx
        .core
        .db
        .call(move |db| db.projects.managed_path(&pid))
        .await
    {
        Ok(Some(managed)) => Ok(managed),
        Ok(None) => Err(fail(
            StatusCode::CONFLICT,
            "Only a named project can link folders",
        )),
        Err(err) => Err(crate::async_err::internal_error(
            "read project directory",
            &err,
        )),
    }
}

async fn prepare_managed_folder(ctx: &AppCtx, id: &str, managed: &str) -> Result<(), Response> {
    let id = id.to_owned();
    let in_use = ctx
        .core
        .db
        .call(move |db| db.projects.managed_path_in_use(&id))
        .await
        .map_err(|err| crate::async_err::internal_error("check session folders", &err))?;
    // Recreating a lost session directory would hide the loss behind an empty folder.
    if !in_use {
        ensure_dir(managed).await?;
    }
    Ok(())
}

async fn put_folders(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    let Some(parsed): Option<FoldersBody> = parse_body(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Expected a folders list");
    };
    let _guard = ctx.chat.chat_manager.lock_project_folders(&id).await;
    let project = match ctx.require_project(&id).await {
        Ok(project) => project,
        Err(err) => return err.into_response(),
    };
    let managed = match managed_path_of(&ctx, &id).await {
        Ok(managed) => managed,
        Err(response) => return response,
    };
    let folders = match validate_folders(parsed.folders).await {
        Ok(folders) => folders,
        Err(err) => return fail(StatusCode::BAD_REQUEST, err.to_string()),
    };
    if *folders.first().unwrap_or(&managed) != project.path
        && let Err(response) = refuse_moving_running_chats(&ctx, &id).await
    {
        return response;
    }
    if folders.is_empty()
        && let Err(response) = prepare_managed_folder(&ctx, &id, &managed).await
    {
        return response;
    }
    let saved = folders.clone();
    match ctx
        .core
        .db
        .call(move |db| db.projects.set_folders(&id, &saved))
        .await
    {
        Ok(()) => ok(folders),
        Err(err) => crate::async_err::internal_error("save project folders", &err),
    }
}

#[derive(Deserialize)]
struct Rename {
    name: String,
}

async fn rename(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>, body: Bytes) -> Response {
    let Some(input): Option<Rename> = parse_body(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Expected a name");
    };
    let name = input.name.trim().to_owned();
    if name.is_empty() || name.chars().any(char::is_control) {
        return fail(StatusCode::BAD_REQUEST, "Enter a project name on one line");
    }
    if let Err(err) = ctx.require_project(&id).await {
        return err.into_response();
    }
    match ctx
        .core
        .db
        .call(move |db| db.projects.rename(&id, &name))
        .await
    {
        Ok(()) => ok(()),
        Err(err) => crate::async_err::internal_error("rename project", &err),
    }
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/projects/{id}/name", axum::routing::put(rename))
        .route("/api/projects/named", post(create_named))
        .route(
            "/api/projects/{id}/folders",
            get(get_folders).put(put_folders),
        )
}

#[cfg(test)]
#[path = "projects_named_tests.rs"]
mod tests;
