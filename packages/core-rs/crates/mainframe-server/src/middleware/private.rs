use crate::{net::is_loopback_request, respond::fail};
use axum::{
    extract::{ConnectInfo, Request},
    http::{StatusCode, header},
    middleware::Next,
    response::Response,
};
use mainframe_runtime::auth::TokenPayload;
use std::net::SocketAddr;

pub(crate) async fn private(
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
    next: Next,
) -> Response {
    if !is_loopback_request(peer, request.headers())
        && request.extensions().get::<TokenPayload>().is_none()
    {
        return fail(StatusCode::UNAUTHORIZED, "Unauthorized");
    }
    let mut response = next.run(request).await;
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response
}
