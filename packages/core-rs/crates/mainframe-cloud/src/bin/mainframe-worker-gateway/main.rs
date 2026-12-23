#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(clippy::unwrap_used, reason = "Test fixtures and assertions")
)]
mod access;
mod config;
mod policy;
mod proxy;
mod queue;
#[cfg(test)]
mod tests;
mod upgrade;

use std::net::Ipv4Addr;
use std::sync::Arc;

use access::{Checker, Denied, Guard};
use axum::Router;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use config::Config;
use policy::Kind;
use proxy::fail;
use tower_http::limit::RequestBodyLimitLayer;

const BODY_LIMIT: usize = 30 * 1024 * 1024;
/// A moved session's files, at most 50 MB and a short header.
const MOVE_LIMIT: usize = 51 * 1024 * 1024;
const MOVE_ROUTE: &str = "/api/projects/{project}/continuations/{move_id}/bundle";

fn cors(headers: &mut HeaderMap, origin: Option<HeaderValue>) {
    if let Some(origin) = origin {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        headers.insert(header::VARY, HeaderValue::from_static("Origin"));
    }
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, PUT, PATCH, DELETE, OPTIONS"),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("Content-Type, Authorization"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
}

async fn admit(checker: Arc<Checker>, request: Request) -> Response {
    let Some(kind) = policy::route(request.method(), request.uri().path(), request.headers())
    else {
        return fail(StatusCode::NOT_FOUND, "Not found");
    };
    if kind == Kind::Document {
        return document(checker.config(), request).await;
    }
    let (query_ticket, query) = policy::split_query(request.uri().query());
    let ticket = match kind {
        Kind::Socket => query_ticket,
        Kind::Http | Kind::Document => policy::bearer(request.headers()),
    };
    let Some(ticket) = ticket else {
        return fail(StatusCode::UNAUTHORIZED, "Unauthorized");
    };
    let proof = match checker.admit(&ticket).await {
        Ok(proof) => proof,
        Err(Denied::Inactive) => return fail(StatusCode::UNAUTHORIZED, "Unauthorized"),
        Err(Denied::Unavailable) => {
            return fail(StatusCode::SERVICE_UNAVAILABLE, "Access check unavailable");
        }
    };
    checker.enroll(ticket);
    let target = match query {
        Some(query) => format!("{}?{query}", request.uri().path()),
        None => request.uri().path().to_owned(),
    };
    let guard = Guard::new(Arc::clone(&checker), proof);
    let config = checker.config();
    match kind {
        Kind::Socket => upgrade::forward(request, config, target, guard).await,
        Kind::Http | Kind::Document => proxy::forward(request, config, target, Some(guard)).await,
    }
}

/// The daemon gives a ticket only to a member who passed the check above, for one load of
/// one page within a minute.
async fn document(config: &Config, request: Request) -> Response {
    let Some(query) = policy::document_query(request.uri().query()) else {
        return fail(StatusCode::NOT_FOUND, "Not found");
    };
    let target = format!("{}?{query}", request.uri().path());
    let mut response = proxy::forward(request, config, target, None).await;
    let headers = response.headers_mut();
    if !headers.contains_key(header::CONTENT_SECURITY_POLICY) && response.status().is_success() {
        return fail(StatusCode::BAD_GATEWAY, "Worker unavailable");
    }
    response.headers_mut().insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    response
}

async fn handle(State(checker): State<Arc<Checker>>, request: Request) -> Response {
    let origin = request.headers().get(header::ORIGIN).cloned();
    let safe = origin
        .as_ref()
        .is_none_or(|value| value.to_str().is_ok_and(policy::safe_origin));
    if !safe {
        return fail(StatusCode::FORBIDDEN, "Origin not allowed");
    }
    let mut response = if request.method() == Method::OPTIONS {
        StatusCode::NO_CONTENT.into_response()
    } else {
        admit(checker, request).await
    };
    cors(response.headers_mut(), origin);
    response
}

fn app(checker: Arc<Checker>) -> Router {
    let moves = Router::new()
        .route(MOVE_ROUTE, any(handle))
        .with_state(Arc::clone(&checker))
        .layer(RequestBodyLimitLayer::new(MOVE_LIMIT));
    Router::new()
        .fallback(handle)
        .with_state(checker)
        .layer(RequestBodyLimitLayer::new(BODY_LIMIT))
        .merge(moves)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt().with_ansi(false).init();
    let config = Config::parse(|name| std::env::var(name).ok())?;
    let port = config.gateway_port;
    let checker = Arc::new(Checker::new(config)?);
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
    axum::serve(listener, app(checker)).await?;
    Ok(())
}
