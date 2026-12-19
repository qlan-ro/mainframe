use axum::extract::FromRequestParts;
use axum::http::request::Parts;

use crate::error::ApiError;

/// The caller as verified by the identity provider. Production middleware
/// inserts it as a request `Extension`; nothing else can supply it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedMember {
    pub subject: String,
    pub email: String,
    pub name: String,
}

impl VerifiedMember {
    pub(crate) fn normalized_email(&self) -> String {
        normalize_email(&self.email)
    }
}

pub(crate) fn normalize_email(email: &str) -> String {
    email.trim().to_lowercase()
}

pub(crate) fn is_plausible_email(email: &str) -> bool {
    let email = email.trim();
    match email.split_once('@') {
        Some((local, domain)) => {
            !local.is_empty() && !domain.is_empty() && !email.contains(char::is_whitespace)
        }
        None => false,
    }
}

/// Extracts the verified caller, rejecting the request when the extension is
/// missing or incomplete.
#[derive(Debug, Clone)]
pub struct Caller(pub VerifiedMember);

impl<S: Send + Sync> FromRequestParts<S> for Caller {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let member = parts
            .extensions
            .get::<VerifiedMember>()
            .ok_or_else(ApiError::unauthenticated)?;
        if member.subject.trim().is_empty() || !is_plausible_email(&member.email) {
            return Err(ApiError::unauthenticated());
        }
        Ok(Self(member.clone()))
    }
}
