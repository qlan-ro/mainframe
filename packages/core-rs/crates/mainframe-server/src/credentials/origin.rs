use axum::http::HeaderMap;
use axum::http::header::ORIGIN;

use super::CredentialFailure;
/// The Mac app's signer is native and sends no `Origin`.
pub(crate) fn check_native(headers: &HeaderMap) -> Result<(), CredentialFailure> {
    if headers.contains_key(ORIGIN) {
        return Err(CredentialFailure::OriginNotAllowed);
    }
    Ok(())
}
