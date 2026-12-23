//! Every HTTP route reads its body as JSON, so a body must say that it is JSON.
//! A request without a body needs no `Content-Type`.

use axum::body::{Body, to_bytes};
use axum::extract::Request;
use axum::http::header::CONTENT_TYPE;
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::Next;
use axum::response::Response;

use super::auth::is_webhook_ingress;
use crate::respond::fail;

pub(crate) fn is_json(headers: &HeaderMap) -> bool {
    headers
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|kind| kind.trim().eq_ignore_ascii_case("application/json"))
}

/// Webhook senders choose their own content type, and their route checks a signature instead.
pub(crate) async fn require_json_body(req: Request, next: Next) -> Response {
    if is_json(req.headers()) || is_webhook_ingress(req.uri().path()) {
        return next.run(req).await;
    }
    let (parts, body) = req.into_parts();
    // A proxy may send an empty body in chunks, so only its bytes tell whether there is one.
    if to_bytes(body, 0).await.is_err() {
        return fail(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "Expected Content-Type: application/json",
        );
    }
    next.run(Request::from_parts(parts, Body::empty())).await
}
