use std::sync::Arc;

use axum::Router;
use axum::extract::{Query, State, rejection::QueryRejection};
use axum::response::Response;
use axum::routing::get;
use mainframe_types::lsp::LspLanguageStatus;
use serde::Deserialize;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok};

/// `GET /api/lsp/languages`.
async fn get_languages(
    State(ctx): State<Arc<AppCtx>>,
    query: Result<Query<LanguagesQuery>, QueryRejection>,
) -> Response {
    let project_id = match query {
        Ok(Query(query)) if !query.project_id.is_empty() => query.project_id,
        _ => return fail(axum::http::StatusCode::BAD_REQUEST, "projectId is required"),
    };

    let manager = &ctx.infra.lsp_manager;
    let active = manager.active_languages(&project_id);
    let mut languages = Vec::new();
    for id in manager.registry().language_ids() {
        languages.push(LspLanguageStatus {
            id: id.to_owned(),
            installed: manager.registry().is_installed(id).await,
            active: active.iter().any(|language| language == id),
        });
    }

    ok(serde_json::json!({ "languages": languages }))
}

#[derive(Debug, Deserialize)]
struct LanguagesQuery {
    #[serde(rename = "projectId")]
    project_id: String,
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/lsp/languages", get(get_languages))
}
