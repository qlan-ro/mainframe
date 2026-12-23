use axum::{
    extract::{MatchedPath, Request},
    middleware::Next,
    response::Response,
};
use std::time::Instant;

pub(crate) const HEALTH: &str = "/healthz";

/// Logs the route pattern. The real path, query and headers can hold identifiers or secrets.
pub(crate) async fn record(request: Request, next: Next) -> Response {
    let method = request.method().clone();
    let route = request.extensions().get::<MatchedPath>().cloned();
    let started = Instant::now();
    let response = next.run(request).await;
    let route = route.as_ref().map_or("unmatched", MatchedPath::as_str);
    let status = response.status();
    if route != HEALTH || !status.is_success() {
        tracing::info!(
            %method,
            route,
            status = status.as_u16(),
            duration_ms = started.elapsed().as_millis(),
            "request"
        );
    }
    response
}
