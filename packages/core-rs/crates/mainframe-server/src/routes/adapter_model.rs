use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use mainframe_types::chat::Chat;
use mainframe_types::model_choice::CliDefaults;
use mainframe_types::settings_kv::SettingsKv as _;
use serde::Deserialize;

use crate::{
    cli_defaults::{self, Place},
    ctx::AppCtx,
    respond::{ApiError, fail, ok},
    routes::git_scope::resolve_git_path,
};

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ModelQuery {
    project_id: Option<String>,
    chat_id: Option<String>,
    /// The folder picked for a session not sent yet.
    folder: Option<String>,
}

pub(super) async fn resolve(
    State(ctx): State<Arc<AppCtx>>,
    Path(adapter_id): Path<String>,
    Query(query): Query<ModelQuery>,
) -> Response {
    let Some(adapter) = ctx.core.adapter_registry.get(&adapter_id) else {
        return fail(StatusCode::NOT_FOUND, "Adapter not found");
    };
    let folder = match picked_folder(&ctx, &query).await {
        Ok(folder) => folder,
        Err(error) => return error.into_response(),
    };
    if let Some(id) = &query.chat_id {
        return observed_model(&ctx, &adapter_id, id, query.project_id.as_deref()).await;
    }
    let cwd = match folder {
        Some(folder) => folder,
        None => match project_path(&ctx, query.project_id).await {
            Ok(path) => path,
            Err(response) => return response.into_response(),
        },
    };
    let key = format!("{adapter_id}.executablePath");
    let executable = match ctx.core.db.get("provider", &key).await {
        Ok(value) => value.filter(|value| !value.is_empty()),
        Err(err) => return crate::async_err::internal_error("get provider executable", &err),
    };
    ok(adapter.configured_model(cwd, executable).await)
}

/// What a chat, or a new chat in a project, that chose no model or effort runs at. A live
/// session answers with what it holds, and only a failed read without one is an error.
pub(super) async fn cli_defaults(
    State(ctx): State<Arc<AppCtx>>,
    Path(adapter_id): Path<String>,
    Query(query): Query<ModelQuery>,
) -> Response {
    if ctx.core.adapter_registry.get(&adapter_id).is_none() {
        return fail(StatusCode::NOT_FOUND, "Adapter not found");
    }
    let folder = match picked_folder(&ctx, &query).await {
        Ok(folder) => folder,
        Err(error) => return error.into_response(),
    };
    let defaults = match &query.chat_id {
        Some(id) => {
            let chat = match ctx.require_chat(id).await {
                Ok(chat) => chat,
                Err(error) => return error.into_response(),
            };
            if query.project_id.is_some_and(|id| id != chat.project_id) {
                return fail(
                    StatusCode::BAD_REQUEST,
                    "The session is not in this project",
                );
            }
            chat_defaults(&ctx, &adapter_id, &chat).await
        }
        None => {
            if let Some(id) = &query.project_id
                && let Err(error) = ctx.require_project(id).await
            {
                return error.into_response();
            }
            let place = Place {
                project_id: query.project_id.as_deref(),
                directory: folder.as_deref(),
            };
            read_defaults(&ctx, &adapter_id, place).await
        }
    };
    match defaults {
        Some(defaults) => ok(defaults),
        None => fail(
            StatusCode::BAD_GATEWAY,
            "Couldn’t read the provider’s own settings",
        ),
    }
}

/// The folder the request names, once it is known to belong to its project.
async fn picked_folder(ctx: &AppCtx, query: &ModelQuery) -> Result<Option<String>, ApiError> {
    let Some(folder) = query.folder.as_deref() else {
        return Ok(None);
    };
    let Some(project_id) = &query.project_id else {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "folder needs a projectId",
        ));
    };
    let chat_id = query.chat_id.as_deref();
    let path = resolve_git_path(ctx, project_id, chat_id, Some(folder)).await?;
    Ok(Some(path))
}

async fn read_defaults(ctx: &AppCtx, adapter_id: &str, place: Place<'_>) -> Option<CliDefaults> {
    cli_defaults::read(&ctx.core.db, &ctx.core.adapter_registry, adapter_id, place).await
}

async fn chat_defaults(ctx: &AppCtx, adapter_id: &str, chat: &Chat) -> Option<CliDefaults> {
    let session = ctx
        .chat
        .chat_manager
        .get_session_for_chat(&chat.id)
        .filter(|_| chat.adapter_id == adapter_id);
    let held = session.map(|session| session.effort());
    let Some((model, effort)) = held.and_then(|held| Some((held.model, held.next?))) else {
        return read_defaults(ctx, adapter_id, Place::of(chat)).await;
    };
    let model = match model {
        Some(model) => Some(model),
        // The CLI still has to choose: it reads its configuration when the first turn starts.
        None => read_defaults(ctx, adapter_id, Place::of(chat))
            .await
            .and_then(|defaults| defaults.model),
    };
    Some(CliDefaults { model, effort })
}

async fn observed_model(
    ctx: &AppCtx,
    adapter_id: &str,
    chat_id: &str,
    project_id: Option<&str>,
) -> Response {
    let manager = &ctx.chat.chat_manager;
    let Some(chat) = manager.get_chat(chat_id) else {
        return ApiError::chat_not_found().into_response();
    };
    if chat.adapter_id != adapter_id || project_id.is_some_and(|id| id != chat.project_id) {
        return fail(
            StatusCode::BAD_REQUEST,
            "The session does not match this provider and project",
        );
    }
    let Some(session) = manager
        .get_session_for_chat(chat_id)
        .filter(|s| s.is_spawned())
    else {
        return ok(None::<String>);
    };
    let model = session.effective_model().await;
    let unchanged = session.is_spawned()
        && manager
            .get_session_for_chat(chat_id)
            .is_some_and(|current| Arc::ptr_eq(&current, &session));
    ok(if unchanged { model } else { None })
}

async fn project_path(ctx: &AppCtx, id: Option<String>) -> Result<String, ApiError> {
    let Some(id) = id else {
        return dirs::home_dir()
            .map(|p| p.to_string_lossy().into_owned())
            .ok_or_else(|| {
                ApiError::new(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Home directory unavailable",
                )
            });
    };
    Ok(ctx.require_project(&id).await?.path)
}
