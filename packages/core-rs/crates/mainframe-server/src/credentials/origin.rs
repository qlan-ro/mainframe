use axum::http::HeaderMap;
use axum::http::header::ORIGIN;

use super::CredentialFailure;
use crate::cors_origin::is_allowed_origin;

/// Only the app's own origins, unlike `middleware/source.rs`, which also takes the address
/// the request was sent to.
pub(crate) fn check_origin(headers: &HeaderMap) -> Result<(), CredentialFailure> {
    let mut origins = headers.get_all(ORIGIN).iter();
    if origins.all(|origin| is_allowed_origin(origin.to_str().ok())) {
        Ok(())
    } else {
        Err(CredentialFailure::OriginNotAllowed)
    }
}

/// The Mac app's signer is native and sends no `Origin`.
pub(crate) fn check_native(headers: &HeaderMap) -> Result<(), CredentialFailure> {
    if headers.contains_key(ORIGIN) {
        return Err(CredentialFailure::OriginNotAllowed);
    }
    Ok(())
}
