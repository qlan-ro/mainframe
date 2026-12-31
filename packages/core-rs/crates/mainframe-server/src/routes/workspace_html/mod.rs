use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{
    ConnectInfo, DefaultBodyLimit, Path as AxPath, State,
    rejection::{JsonRejection, PathRejection},
};
use axum::http::{StatusCode, header};
use axum::middleware::{Next, from_fn};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Extension, Json, Router};
use mainframe_runtime::auth::TokenPayload;
use serde::{Deserialize, Deserializer};
use serde_json::json;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use crate::ctx::AppCtx;
use crate::net::is_loopback_request;
use crate::respond::{ApiError, fail, ok};
use crate::routes::files::is_html;
use crate::routes::git_scope::{ResolvedGitScope, resolve_own_folder, resolve_work_scope};
use crate::routes::kept_file::kept_file;

mod assets;
mod css;
mod document;
mod paths;
mod report;
mod tickets;

const POLICY: &str = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Purpose {
    Preview,
    Report,
    Source,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Request {
    purpose: Purpose,
    path: String,
    #[serde(default, deserialize_with = "identifier")]
    project_id: Option<String>,
    #[serde(default, deserialize_with = "identifier")]
    chat_id: Option<String>,
    /// The folder picked for a session not sent yet.
    #[serde(default, deserialize_with = "present")]
    folder: Option<String>,
}

/// A `null` is refused: read as absent, it would open the project's first folder.
fn present<'de, D: Deserializer<'de>>(input: D) -> Result<Option<String>, D::Error> {
    String::deserialize(input).map(Some)
}

fn identifier<'de, D: Deserializer<'de>>(input: D) -> Result<Option<String>, D::Error> {
    let value = String::deserialize(input)?;
    mainframe_orchestration::input::check_id("id", &value)
        .map_err(|_| serde::de::Error::custom("Invalid identifier"))?;
    Ok(Some(value))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Redemption {
    ticket: String,
}

struct Service {
    grants: tickets::Grants,
    builds: Arc<Semaphore>,
}

impl Service {
    async fn build_permit(&self) -> Result<OwnedSemaphorePermit, ApiError> {
        let acquire = self.builds.clone().acquire_owned();
        match tokio::time::timeout(Duration::from_secs(2), acquire).await {
            Ok(Ok(permit)) => Ok(permit),
            _ => Err(ApiError::Unavailable("HTML preview service busy".into())),
        }
    }
}

type Caller = Option<TokenPayload>;

async fn authorize(
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    mut req: axum::extract::Request,
    next: Next,
) -> Response {
    let caller = req.extensions().get::<TokenPayload>().cloned();
    let local = is_loopback_request(peer, req.headers());
    let mut response = if !local && caller.is_none() {
        fail(StatusCode::UNAUTHORIZED, "Unauthorized")
    } else {
        req.extensions_mut().insert(caller);
        next.run(req).await
    };
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response.headers_mut().insert(
        header::REFERRER_POLICY,
        header::HeaderValue::from_static("no-referrer"),
    );
    response
}

fn invalid() -> ApiError {
    ApiError::BadRequest("Invalid workspace HTML request".into())
}

struct Object<T>(T);

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Object<T> {
    fn deserialize<D: Deserializer<'de>>(input: D) -> Result<Self, D::Error> {
        use serde::de::{MapAccess, Visitor, value::MapAccessDeserializer};

        struct ObjectVisitor<T>(std::marker::PhantomData<T>);

        impl<'de, T: Deserialize<'de>> Visitor<'de> for ObjectVisitor<T> {
            type Value = Object<T>;

            fn expecting(&self, out: &mut std::fmt::Formatter) -> std::fmt::Result {
                out.write_str("a JSON object")
            }

            fn visit_map<M: MapAccess<'de>>(self, map: M) -> Result<Self::Value, M::Error> {
                T::deserialize(MapAccessDeserializer::new(map)).map(Object)
            }
        }

        input.deserialize_map(ObjectVisitor(std::marker::PhantomData))
    }
}

type Body<T> = Result<Json<Object<T>>, JsonRejection>;

impl Request {
    /// The scope to open it in, once its path names the kept copy of a page whose worktree is gone.
    async fn locate(&mut self, ctx: &AppCtx) -> Result<(Option<ResolvedGitScope>, bool), ApiError> {
        if let Some(project) = &self.project_id
            && is_html(Path::new(&self.path))
            && let Some((scope, path)) =
                kept_file(ctx, project, self.chat_id.as_deref(), &self.path).await
        {
            self.path = format!("{}/{path}", scope.path);
            return Ok((Some(scope), true));
        }
        Ok((self.scope(ctx).await?, false))
    }

    async fn scope(&self, ctx: &AppCtx) -> Result<Option<ResolvedGitScope>, ApiError> {
        let path = Path::new(&self.path);
        if self.path.len() > 4096 || self.path.contains('\0') || !is_html(path) {
            return Err(invalid());
        }
        let (chat, folder) = (self.chat_id.as_deref(), self.folder.as_deref());
        match (&self.project_id, chat) {
            (Some(id), _) => resolve_work_scope(ctx, id, chat, folder).await.map(Some),
            (None, Some(chat)) if folder.is_none() => {
                resolve_own_folder(ctx, chat, &self.path).await
            }
            (None, None) if path.is_absolute() && folder.is_none() => Ok(None),
            _ => Err(invalid()),
        }
    }
}

async fn select(
    State(ctx): State<Arc<AppCtx>>,
    Extension(service): Extension<Arc<Service>>,
    Extension(caller): Extension<Caller>,
    body: Body<Request>,
) -> Result<Response, ApiError> {
    let Json(Object(mut request)) = body.map_err(|_| invalid())?;
    let (scope, kept) = request.locate(&ctx).await?;
    tokio::task::spawn_blocking(move || {
        let (target, file) = paths::Target::open(&ctx.core.own_files, &request, scope)?;
        let mut result = json!({"absolutePath":target.path, "access":target.access});
        if kept || request.project_id.is_none() {
            // Read-only, like a page outside the project.
            result["access"] = json!("external");
        }
        if kept {
            result["kept"] = json!(true);
        }
        match request.purpose {
            Purpose::Source => result["content"] = json!(target.read(file)?),
            Purpose::Preview | Purpose::Report => {
                let (id, ticket) = service.grants.issue(caller, request, target)?;
                result["documentId"] = json!(id);
                result["ticket"] = json!(ticket);
            }
        }
        Ok(ok(result))
    })
    .await
    .map_err(|err| ApiError::internal("open workspace HTML", err))?
}

async fn redeem(
    State(ctx): State<Arc<AppCtx>>,
    Extension(service): Extension<Arc<Service>>,
    Extension(caller): Extension<Caller>,
    path: Result<AxPath<String>, PathRejection>,
    body: Body<Redemption>,
) -> Result<Response, ApiError> {
    let AxPath(id) = path.map_err(|_| invalid())?;
    let Json(Object(body)) = body.map_err(|_| invalid())?;
    let (mut request, expected) = service.grants.consume(&id, &body.ticket, caller)?;
    let (scope, _) = request.locate(&ctx).await?;
    let permit = service.build_permit().await?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let (target, file) = paths::Target::open(&ctx.core.own_files, &request, scope)?;
        if target != expected {
            return Err(ApiError::Conflict("HTML file or workspace changed".into()));
        }
        let html = target.read(file)?;
        if matches!(request.purpose, Purpose::Report)
            && let Some(response) = report::build(&target, &html)?
        {
            return Ok(response);
        }
        let html = document::build(&target, html)?;
        Ok((
            [
                (header::CONTENT_TYPE, "text/html; charset=utf-8".to_owned()),
                (
                    header::CONTENT_SECURITY_POLICY,
                    format!("sandbox; {POLICY}"),
                ),
            ],
            html,
        )
            .into_response())
    })
    .await
    .map_err(|err| ApiError::internal("build workspace HTML", err))?
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/workspace-html", post(select))
        .route("/api/workspace-html/{document_id}", post(redeem))
        .layer(Extension(Arc::new(Service {
            grants: tickets::Grants::default(),
            builds: Arc::new(Semaphore::new(2)),
        })))
        .layer(DefaultBodyLimit::max(32 * 1024))
        .layer(from_fn(authorize))
}

#[cfg(test)]
mod tests;
