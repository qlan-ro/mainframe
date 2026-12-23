use std::net::SocketAddr;

use axum::http::header::{CONTENT_TYPE, ORIGIN};
use axum::http::{HeaderMap, Method};

use super::CredentialFailure;
use crate::cors_origin::is_allowed_origin;
use crate::external_mcp::is_local_host;
use crate::net::is_loopback_request;

/// Keeps web pages out. The daemon trusts whatever reaches it from this
/// computer, and a browser sends a page's requests from there: across sites
/// with an `Origin`, or, once the page's own name resolves to this computer,
/// with that name as the `Host`. A caller with a device token (`has_token`)
/// may use another name.
pub(crate) fn check_origin(
    peer: SocketAddr,
    method: &Method,
    headers: &HeaderMap,
    has_token: bool,
) -> Result<(), CredentialFailure> {
    let origins = headers.get_all(ORIGIN);
    if !origins
        .iter()
        .all(|origin| is_allowed_origin(origin.to_str().ok()))
    {
        return Err(CredentialFailure::OriginNotAllowed);
    }
    if !has_token && is_loopback_request(peer, headers) && !is_local_host(headers) {
        return Err(CredentialFailure::HostNotAllowed);
    }
    let has_body = matches!(*method, Method::POST | Method::PUT | Method::PATCH);
    if has_body && !is_json(headers) {
        return Err(CredentialFailure::JsonRequired);
    }
    Ok(())
}

/// The Mac app's signer is native and sends no `Origin`, so any page is refused.
pub(crate) fn check_native(headers: &HeaderMap) -> Result<(), CredentialFailure> {
    if headers.contains_key(ORIGIN) {
        return Err(CredentialFailure::OriginNotAllowed);
    }
    Ok(())
}

fn is_json(headers: &HeaderMap) -> bool {
    let content_type = headers
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok());
    content_type.is_some_and(|value| {
        let essence = value.split(';').next().unwrap_or_default();
        essence.trim().eq_ignore_ascii_case("application/json")
    })
}
