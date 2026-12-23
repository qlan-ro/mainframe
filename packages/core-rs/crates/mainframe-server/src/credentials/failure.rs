use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use mainframe_automations::credentials::CredentialError;
use mainframe_db::DbError;

use crate::respond::{fail_code, fail_internal_code};

/// Why a credential request was refused. Clients branch on [`Self::code`].
#[derive(Debug, thiserror::Error)]
pub enum CredentialFailure {
    #[error("Credentials are unavailable")]
    NotRunning,
    #[error("Invalid request body")]
    InvalidBody,
    #[error("Use a name of 1 to 80 visible characters, with single spaces.")]
    InvalidName,
    #[error(
        "Name 1 to 20 hosts, each a host name with an optional port, without a scheme or path."
    )]
    InvalidHosts,
    #[error("Enter a value of up to 16 KB.")]
    InvalidValue,
    #[error("This grant is not possible: {0}")]
    InvalidGrant(&'static str),
    #[error("The key must be a raw 32-byte Ed25519 public key in base64.")]
    InvalidKey,
    #[error("This change takes no value.")]
    ValueUnexpected,
    #[error("The request needs the value with the approval.")]
    ValueMissing,
    #[error("Another credential already has this name.")]
    NameTaken,
    #[error("Voice is not available on a project worker.")]
    VoiceNotOffered,
    #[error("There is already a voice key. Replace its value instead.")]
    VoiceExists,
    #[error("Credential not found")]
    NotFound,
    #[error("Grant not found")]
    GrantNotFound,
    #[error("Automation credentials are changed under Automations.")]
    AutomationManaged,
    #[error("Send a credential value only over HTTPS or from this computer.")]
    InsecureTransport,
    #[error("Only the Mainframe app may register its key.")]
    AppTokenRequired,
    #[error("Send a value only from a paired device. The Mac app asks for one itself.")]
    DeviceTokenRequired,
    #[error("This page may not use credentials.")]
    OriginNotAllowed,
    #[error("Address this computer as localhost or 127.0.0.1.")]
    HostNotAllowed,
    #[error("Send the body as application/json.")]
    JsonRequired,
    #[error("Register the Mac app with this computer before changing credentials.")]
    KeyMissing,
    #[error("This computer already has a registered key.")]
    KeyRegistered,
    #[error("The approval was signed by a key this computer does not know.")]
    KeyUnknown,
    #[error("The approval is not signed.")]
    SignatureMissing,
    #[error("The signature does not match the request.")]
    SignatureInvalid,
    #[error("Request not found")]
    RequestNotFound,
    #[error("The request has expired. Ask again.")]
    RequestExpired,
    #[error("The request was already decided.")]
    RequestUsed,
    #[error("The credential changed after the request was made. Ask again.")]
    RequestStale,
    #[error("Too many requests are waiting. Decide or decline some first.")]
    TooManyRequests,
    #[error("This computer has a system keychain, so credentials stay in it.")]
    KeychainPresent,
    #[error("A Mac keeps credentials in its keychain only.")]
    PlaintextUnsupported,
    #[error(transparent)]
    Storage(#[from] CredentialError),
    #[error(transparent)]
    Database(#[from] DbError),
}

impl CredentialFailure {
    pub fn code(&self) -> &'static str {
        self.answer().1
    }

    fn answer(&self) -> (StatusCode, &'static str) {
        const BAD: StatusCode = StatusCode::BAD_REQUEST;
        const DENIED: StatusCode = StatusCode::FORBIDDEN;
        match self {
            Self::NotRunning => (StatusCode::SERVICE_UNAVAILABLE, "credentials_unavailable"),
            Self::InvalidBody => (BAD, "invalid_body"),
            Self::InvalidName => (BAD, "invalid_name"),
            Self::InvalidHosts => (BAD, "invalid_hosts"),
            Self::InvalidValue => (BAD, "invalid_value"),
            Self::InvalidGrant(_) => (BAD, "invalid_grant"),
            Self::InvalidKey => (BAD, "invalid_key"),
            Self::ValueUnexpected => (BAD, "value_unexpected"),
            Self::ValueMissing => (BAD, "value_missing"),
            Self::NameTaken => (StatusCode::CONFLICT, "name_taken"),
            Self::VoiceNotOffered => (DENIED, "voice_not_offered"),
            Self::VoiceExists => (StatusCode::CONFLICT, "voice_key_exists"),
            Self::NotFound => (StatusCode::NOT_FOUND, "credential_not_found"),
            Self::GrantNotFound => (StatusCode::NOT_FOUND, "grant_not_found"),
            Self::AutomationManaged => (StatusCode::CONFLICT, "automation_managed"),
            Self::InsecureTransport => (DENIED, "insecure_transport"),
            Self::AppTokenRequired => (DENIED, "app_token_required"),
            Self::DeviceTokenRequired => (DENIED, "device_token_required"),
            Self::OriginNotAllowed => (DENIED, "origin_not_allowed"),
            Self::HostNotAllowed => (DENIED, "host_not_allowed"),
            Self::JsonRequired => (StatusCode::UNSUPPORTED_MEDIA_TYPE, "json_required"),
            Self::KeyMissing => (StatusCode::CONFLICT, "signing_key_missing"),
            Self::KeyRegistered => (StatusCode::CONFLICT, "signing_key_registered"),
            Self::KeyUnknown => (DENIED, "signing_key_unknown"),
            Self::SignatureMissing => (DENIED, "signature_missing"),
            Self::SignatureInvalid => (DENIED, "signature_invalid"),
            Self::RequestNotFound => (StatusCode::NOT_FOUND, "request_not_found"),
            Self::RequestExpired => (StatusCode::GONE, "request_expired"),
            Self::RequestUsed => (StatusCode::CONFLICT, "request_used"),
            Self::RequestStale => (StatusCode::CONFLICT, "request_stale"),
            Self::TooManyRequests => (StatusCode::TOO_MANY_REQUESTS, "too_many_requests"),
            Self::KeychainPresent => (StatusCode::CONFLICT, "keychain_present"),
            Self::PlaintextUnsupported => (StatusCode::CONFLICT, "plaintext_unsupported"),
            Self::Storage(err) => (storage_status(err), err.code()),
            Self::Database(_) => (StatusCode::INTERNAL_SERVER_ERROR, "storage_failed"),
        }
    }
}

/// Only the states a person can act on get a status of their own.
pub(crate) fn storage_status(err: &CredentialError) -> StatusCode {
    match err {
        CredentialError::Locked
        | CredentialError::Unanswered
        | CredentialError::Unavailable
        | CredentialError::NotDeleted
        | CredentialError::OlderValueRemains(_) => StatusCode::SERVICE_UNAVAILABLE,
        CredentialError::PlaintextNotAccepted => StatusCode::CONFLICT,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

impl IntoResponse for CredentialFailure {
    fn into_response(self) -> Response {
        let (status, code) = self.answer();
        if status == StatusCode::INTERNAL_SERVER_ERROR {
            return fail_internal_code(
                "credential request",
                &self,
                code,
                "The credential store failed.",
            );
        }
        fail_code(status, code, &self)
    }
}
