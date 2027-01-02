//! Runs one version of an artifact's HTML page, with only what the person on this worker
//! allowed that version to do.
//!
//! The page has no daemon address in its policy and an opaque origin, whatever it was
//! allowed: its files are inlined, and saved data travels through the embedding app.

use std::collections::BTreeMap;
use std::sync::Arc;

use axum::extract::rejection::JsonRejection;
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::{HeaderName, StatusCode, header};
use axum::middleware::from_fn;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use mainframe_db::artifact_drafts::{self, DraftFile};
use mainframe_db::artifact_previews::{self as previews, Kind, Permissions, Target};
use serde::Deserialize;
use serde_json::json;

use super::artifact_drafts::{File, decode};
use crate::ctx::AppCtx;
use crate::middleware::private;
use crate::respond::{ApiError, ok, ok_empty};

mod page;
mod policy;
mod tickets;

#[derive(Deserialize)]
struct TargetPath {
    id: String,
    kind: Kind,
    artifact: String,
    version: i64,
}

impl TargetPath {
    fn target(self) -> Result<Target, ApiError> {
        let id = &self.artifact;
        if self.version < 1 || id.is_empty() || id.len() > 256 || id.contains(char::is_control) {
            return Err(ApiError::BadRequest("Invalid artifact version".into()));
        }
        Ok(Target {
            project: self.id,
            kind: self.kind,
            id: self.artifact,
            version: self.version,
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Bundle {
    entrypoint: String,
    files: Vec<File>,
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct Open {
    /// The page to run. The entrypoint when absent.
    path: Option<String>,
    /// A published version's files, which live in Cloud. A draft's are already here.
    bundle: Option<Bundle>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Saved {
    data: BTreeMap<String, Option<String>>,
}

fn invalid(error: JsonRejection) -> ApiError {
    ApiError::new(error.status(), "Invalid preview request")
}

fn moved_on() -> ApiError {
    ApiError::Conflict("This draft changed. Open its latest revision.".into())
}

async fn read_permissions(
    State(ctx): State<Arc<AppCtx>>,
    Path(path): Path<TargetPath>,
) -> Result<Response, ApiError> {
    let target = path.target()?;
    let grant = ctx.core.db.call(move |db| previews::get(db, &target));
    Ok(ok(grant.await?.ok_or_else(moved_on)?.permissions))
}

async fn set_permissions(
    State(ctx): State<Arc<AppCtx>>,
    Path(path): Path<TargetPath>,
    body: Result<Json<Permissions>, JsonRejection>,
) -> Result<Response, ApiError> {
    let target = path.target()?;
    let allow = body.map_err(invalid)?.0;
    let current = ctx
        .core
        .db
        .call(move |db| previews::set(db, &target, allow))
        .await?;
    current.then(|| ok(allow)).ok_or_else(moved_on)
}

async fn save_data(
    State(ctx): State<Arc<AppCtx>>,
    Path(path): Path<TargetPath>,
    body: Result<Json<Saved>, JsonRejection>,
) -> Result<Response, ApiError> {
    let target = path.target()?;
    let data = body.map_err(invalid)?.0.data;
    if data.values().flatten().map(String::len).sum::<usize>() >= previews::MAX_SAVED_BYTES {
        return Err(ApiError::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "This page can save up to 1 MB.",
        ));
    }
    let stored = ctx
        .core
        .db
        .call(move |db| previews::save_data(db, &target, data))
        .await?;
    if !stored {
        let message = "This version may not save data.";
        return Err(ApiError::new(StatusCode::FORBIDDEN, message));
    }
    Ok(ok_empty())
}

async fn files(
    ctx: &AppCtx,
    target: &Target,
    bundle: Option<Bundle>,
) -> Result<(String, Vec<DraftFile>), ApiError> {
    match (target.kind, bundle) {
        (Kind::Published, Some(bundle)) => {
            let files = tokio::task::spawn_blocking(move || decode(bundle.files))
                .await
                .map_err(|error| ApiError::internal("decode preview bundle", error))??;
            Ok((bundle.entrypoint, files))
        }
        (Kind::Draft, None) => {
            let (project, id) = (target.project.clone(), target.id.clone());
            let draft = ctx
                .core
                .db
                .call(move |db| artifact_drafts::get(db, &project, &id))
                .await?;
            if draft.summary.revision != target.version {
                return Err(moved_on());
            }
            Ok((draft.summary.entrypoint, draft.files))
        }
        _ => Err(ApiError::BadRequest(
            "Send a bundle for a published version only".into(),
        )),
    }
}

/// Prepares the page and answers with a ticket for its one load.
async fn open(
    State(ctx): State<Arc<AppCtx>>,
    Path(path): Path<TargetPath>,
    body: Result<Json<Open>, JsonRejection>,
) -> Result<Response, ApiError> {
    let target = path.target()?;
    let request = body.map_err(invalid)?.0;
    let known = target.clone();
    let grant = ctx
        .core
        .db
        .call(move |db| previews::get(db, &known))
        .await?
        .ok_or_else(moved_on)?;
    let (entrypoint, files) = files(&ctx, &target, request.bundle).await?;
    let path = request.path.unwrap_or(entrypoint);
    let page = page::Page::new(path, files)?;
    let ticket = tickets::issue(target, page)
        .ok_or_else(|| ApiError::Unavailable("Preview service busy".into()))?;
    Ok(ok(json!({
        "ticket": ticket,
        "sandbox": policy::sandbox(grant.permissions),
        "permissions": grant.permissions,
    })))
}

#[derive(Deserialize)]
struct DocumentQuery {
    #[serde(default)]
    ticket: String,
}

async fn document(
    State(ctx): State<Arc<AppCtx>>,
    Query(query): Query<DocumentQuery>,
) -> Result<Response, ApiError> {
    let missing = || ApiError::NotFound("Preview not found".into());
    let (target, page) = tickets::redeem(&query.ticket).ok_or_else(missing)?;
    // Read again here, so a permission withdrawn since the ticket was issued is not honoured.
    let grant = ctx
        .core
        .db
        .call(move |db| previews::get(db, &target))
        .await?
        .ok_or_else(missing)?;
    let allow = grant.permissions;
    let html = tokio::task::spawn_blocking(move || page.document(&grant))
        .await
        .map_err(|error| ApiError::internal("build preview", error))??;
    let headers = [
        (header::CONTENT_TYPE, "text/html; charset=utf-8"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::REFERRER_POLICY, "no-referrer"),
        (header::CACHE_CONTROL, "no-store"),
        (HeaderName::from_static("x-dns-prefetch-control"), "off"),
        (
            HeaderName::from_static("cross-origin-resource-policy"),
            "cross-origin",
        ),
    ];
    let policy = [(header::CONTENT_SECURITY_POLICY, policy::content(allow))];
    Ok((headers, policy, html).into_response())
}

pub fn router() -> Router<Arc<AppCtx>> {
    const TARGET: &str = "/api/projects/{id}/artifact-previews/{kind}/{artifact}/{version}";
    Router::new()
        .route(
            TARGET,
            post(open).layer(DefaultBodyLimit::max(15 * 1024 * 1024)),
        )
        .route(
            &format!("{TARGET}/permissions"),
            get(read_permissions)
                .put(set_permissions)
                .layer(DefaultBodyLimit::max(1024)),
        )
        .route(
            &format!("{TARGET}/data"),
            // Replacing every entry can include both sets of keys and a null for each deletion.
            put(save_data).layer(DefaultBodyLimit::max(3 * previews::MAX_SAVED_BYTES)),
        )
        .layer(from_fn(private))
}

pub fn document_router() -> Router<Arc<AppCtx>> {
    Router::new().route(
        "/api/html-preview-document/artifact/page",
        get(document).head(|| async { StatusCode::METHOD_NOT_ALLOWED }),
    )
}
