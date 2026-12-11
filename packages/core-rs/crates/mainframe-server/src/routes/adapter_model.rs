use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use mainframe_types::settings_kv::SettingsKv as _;
use serde::Deserialize;

use crate::{
    cli_defaults::{self, Place},
    ctx::AppCtx,
    respond::{fail, ok},
};

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ModelQuery {
    project_id: Option<String>,
    chat_id: Option<String>,
}

pub(super) async fn resolve(
    State(ctx): State<Arc<AppCtx>>,
    Path(adapter_id): Path<String>,
    Query(query): Query<ModelQuery>,
) -> Response {
    let Some(adapter) = ctx.core.adapter_registry.get(&adapter_id) else {
        return fail(StatusCode::NOT_FOUND, "Adapter not found");
    };
    if let Some(id) = &query.chat_id {
        return observed_model(&ctx, &adapter_id, id, query.project_id.as_deref()).await;
    }
    let cwd = match project_path(&ctx, query.project_id).await {
        Ok(path) => path,
        Err(response) => return response.into_response(),
    };
    let key = format!("{adapter_id}.executablePath");
    let executable = match ctx.core.db.get("provider", &key).await {
        Ok(value) => value.filter(|value| !value.is_empty()),
        Err(err) => return crate::async_err::internal_error("get provider executable", &err),
    };
    ok(adapter.configured_model(cwd, executable).await)
}

/// The effort the CLI's own configuration sets where a chat (or a new chat in
/// a project) runs; `null` when it sets none. A failed read is an error, so a
/// client can tell it from "not configured".
pub(super) async fn configured_effort(
    State(ctx): State<Arc<AppCtx>>,
    Path(adapter_id): Path<String>,
    Query(query): Query<ModelQuery>,
) -> Response {
    if ctx.core.adapter_registry.get(&adapter_id).is_none() {
        return fail(StatusCode::NOT_FOUND, "Adapter not found");
    }
    let chat = match &query.chat_id {
        Some(id) => match ctx.require_chat(id).await {
            Ok(chat) => Some(chat),
            Err(error) => return error.into_response(),
        },
        None => None,
    };
    if let Some(id) = &query.project_id
        && let Err(error) = ctx.require_project(id).await
    {
        return error.into_response();
    }
    let place = chat.as_ref().map_or(
        Place {
            project_id: query.project_id.as_deref(),
            directory: None,
        },
        Place::of,
    );
    match cli_defaults::read(&ctx.core.db, &ctx.core.adapter_registry, &adapter_id, place).await {
        Some(defaults) => ok(defaults.effort),
        None => fail(
            StatusCode::BAD_GATEWAY,
            "Could not read the CLI configuration",
        ),
    }
}

async fn observed_model(
    ctx: &AppCtx,
    adapter_id: &str,
    chat_id: &str,
    project_id: Option<&str>,
) -> Response {
    let manager = &ctx.chat.chat_manager;
    let Some(chat) = manager.get_chat(chat_id) else {
        return crate::respond::ApiError::chat_not_found().into_response();
    };
    if chat.adapter_id != adapter_id || project_id.is_some_and(|id| id != chat.project_id) {
        return fail(
            StatusCode::BAD_REQUEST,
            "Chat does not match adapter and project",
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

async fn project_path(
    ctx: &AppCtx,
    id: Option<String>,
) -> Result<String, crate::respond::ApiError> {
    let Some(id) = id else {
        return dirs::home_dir()
            .map(|p| p.to_string_lossy().into_owned())
            .ok_or_else(|| {
                crate::respond::ApiError::new(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Home directory unavailable",
                )
            });
    };
    Ok(ctx.require_project(&id).await?.path)
}
