use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde_json::json;

/// Every way a voice request fails, as the stable codes `VoiceErrorCode` lists
/// in `packages/types`. No variant carries the provider's words.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum VoiceError {
    #[error("Voice needs the Mainframe app or a paired device")]
    AccessDenied,
    #[error("Add an OpenAI key to use voice")]
    NoKey,
    #[error("The voice key could not be read or deleted")]
    KeyStore,
    #[error("Unlock the system keychain to use the voice key")]
    KeyLocked,
    #[error("The voice key is not allowed for OpenAI's address")]
    KeyWrongHost,
    #[error("Invalid voice request")]
    InvalidRequest,
    #[error("The recording is too large")]
    RecordingTooLarge,
    #[error("The recording is too long")]
    RecordingTooLong,
    #[error("This audio format is not supported")]
    UnsupportedAudio,
    #[error("This voice session has ended")]
    SessionNotFound,
    #[error("OpenAI rejected the voice key")]
    KeyRejected,
    #[error("The OpenAI account is out of credit")]
    QuotaExceeded,
    #[error("OpenAI is limiting voice requests")]
    RateLimited,
    #[error("The voice model is not available to this key")]
    ModelUnavailable,
    #[error("OpenAI refused the voice request")]
    ProviderRefused,
    #[error("OpenAI voice is unavailable")]
    ProviderUnavailable,
    #[error("OpenAI voice did not answer in time")]
    ProviderTimeout,
}

impl VoiceError {
    pub fn code(self) -> &'static str {
        self.parts().1
    }

    fn parts(self) -> (StatusCode, &'static str) {
        match self {
            Self::AccessDenied => (StatusCode::UNAUTHORIZED, "voice_access_denied"),
            Self::NoKey => (StatusCode::CONFLICT, "voice_no_key"),
            Self::KeyStore => (StatusCode::SERVICE_UNAVAILABLE, "voice_key_store"),
            Self::KeyLocked => (StatusCode::SERVICE_UNAVAILABLE, "voice_key_locked"),
            Self::KeyWrongHost => (StatusCode::CONFLICT, "voice_key_wrong_host"),
            Self::InvalidRequest => (StatusCode::BAD_REQUEST, "voice_invalid_request"),
            Self::RecordingTooLarge => (StatusCode::PAYLOAD_TOO_LARGE, "voice_recording_too_large"),
            Self::RecordingTooLong => (StatusCode::PAYLOAD_TOO_LARGE, "voice_recording_too_long"),
            Self::UnsupportedAudio => (
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "voice_unsupported_audio",
            ),
            Self::SessionNotFound => (StatusCode::NOT_FOUND, "voice_session_not_found"),
            // Not 401: that would read as the daemon rejecting the device's own token.
            Self::KeyRejected => (StatusCode::BAD_GATEWAY, "voice_key_rejected"),
            Self::QuotaExceeded => (StatusCode::BAD_GATEWAY, "voice_quota_exceeded"),
            Self::RateLimited => (StatusCode::BAD_GATEWAY, "voice_rate_limited"),
            Self::ModelUnavailable => (StatusCode::BAD_GATEWAY, "voice_model_unavailable"),
            Self::ProviderRefused => (StatusCode::BAD_GATEWAY, "voice_provider_refused"),
            Self::ProviderUnavailable => (StatusCode::BAD_GATEWAY, "voice_provider_unavailable"),
            Self::ProviderTimeout => (StatusCode::GATEWAY_TIMEOUT, "voice_provider_timeout"),
        }
    }
}

impl IntoResponse for VoiceError {
    fn into_response(self) -> Response {
        let (status, code) = self.parts();
        let body = json!({ "success": false, "code": code, "error": self.to_string() });
        (status, Json(body)).into_response()
    }
}
