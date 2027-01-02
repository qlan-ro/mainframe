use axum::http::StatusCode;
use axum::response::Response;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok};
use crate::routes::project_folders::{managed_dir_name, managed_root};
use mainframe_db::NewNamedProject;

// Serialize before allocating a directory so racing retries cannot leave an extra one behind.
pub(super) async fn create(
    ctx: &AppCtx,
    name: String,
    folders: Vec<String>,
    request_id: Option<String>,
) -> Response {
    let Some(key) = request_id else {
        return insert_project(ctx, name, folders, None).await;
    };
    if key.trim().is_empty() || key.len() > 128 || key.chars().any(char::is_control) {
        return fail(StatusCode::BAD_REQUEST, "Invalid project request ID");
    }
    let _guard = ctx
        .chat
        .chat_manager
        .lock_project_folders(&format!("create:{key}"))
        .await;
    let request_id = key.clone();
    let prior = ctx
        .core
        .db
        .call(move |db| {
            let Some(project) = db.projects.by_create_request(&key)? else {
                return Ok(None);
            };
            let linked = db.projects.folders(&project.id)?;
            Ok(Some((project, linked)))
        })
        .await;
    match prior {
        Ok(None) => insert_project(ctx, name, folders, Some(request_id)).await,
        Ok(Some((project, linked))) if project.name == name && linked == folders => ok(project),
        Ok(Some(_)) => fail(
            StatusCode::CONFLICT,
            "This request already created a different project.",
        ),
        Err(err) => crate::async_err::internal_error("check project request", &err),
    }
}

async fn insert_project(
    ctx: &AppCtx,
    name: String,
    folders: Vec<String>,
    request_id: Option<String>,
) -> Response {
    let id = nanoid::nanoid!();
    let root = managed_root(&ctx.core.data_dir, dirs::home_dir().as_deref());
    let managed = root.join(managed_dir_name(&name, &id));
    let managed = managed.to_string_lossy().into_owned();
    if folders.is_empty()
        && let Err(response) = super::ensure_dir(&managed).await
    {
        return response;
    }
    let created = ctx
        .core
        .db
        .call(move |db| {
            db.projects.create_named(&NewNamedProject {
                id: &id,
                request_id: request_id.as_deref(),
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
