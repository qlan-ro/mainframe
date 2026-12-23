//! The calls to OpenAI. Failures leave here as `VoiceError` codes; the
//! provider's body is read only for its machine code and never passed on.

use std::time::Duration;

use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, HeaderValue};
use reqwest::{Client, RequestBuilder, Response, StatusCode};
use serde::de::DeserializeOwned;
use zeroize::Zeroizing;

use super::error::VoiceError;
use super::key::VoiceKey;
use super::recording::Recording;
use super::wire;

const MAX_REPLY_BYTES: usize = 1024 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

pub struct VoiceConfig {
    pub base_url: String,
    pub live_timeout: Duration,
    pub transcribe_timeout: Duration,
    pub hang_up_timeout: Duration,
    /// How long one Live session may run.
    pub live_limit: Duration,
}

impl Default for VoiceConfig {
    fn default() -> Self {
        Self {
            base_url: "https://api.openai.com".into(),
            live_timeout: Duration::from_secs(20),
            transcribe_timeout: Duration::from_secs(90),
            hang_up_timeout: Duration::from_secs(5),
            live_limit: Duration::from_secs(30 * 60),
        }
    }
}

pub(crate) struct LiveAnswer {
    pub session_id: String,
    pub sdp: String,
    pub model: &'static str,
}

pub(super) struct Provider {
    http: Option<Client>,
    config: VoiceConfig,
}

impl Provider {
    pub(super) fn new(config: VoiceConfig) -> Self {
        // Without a client there is no safe default: a plain one follows redirects with the key.
        let http = Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .inspect_err(|error| tracing::error!(%error, "voice HTTP client unavailable"))
            .ok();
        Self { http, config }
    }

    pub(super) async fn start_live(
        &self,
        key: &VoiceKey,
        offer: &str,
    ) -> Result<LiveAnswer, VoiceError> {
        match self.create(key, offer, wire::LIVE_MODEL).await {
            Err(VoiceError::ModelUnavailable) => {
                self.create(key, offer, wire::LIVE_FALLBACK_MODEL).await
            }
            answer => answer,
        }
    }

    async fn create(
        &self,
        key: &VoiceKey,
        offer: &str,
        model: &'static str,
    ) -> Result<LiveAnswer, VoiceError> {
        let request = self
            .post(key, wire::LIVE_SESSIONS_PATH, self.config.live_timeout)?
            .json(&wire::create_session(model, offer));
        let created: wire::CreatedSession = parse(send(request).await?).await?;
        let session_id = created.session.id;
        // It goes into a URL and into the send keys, so nothing else is accepted.
        let usable = (1..=200).contains(&session_id.len())
            && session_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
        if !usable {
            return Err(VoiceError::ProviderUnavailable);
        }
        Ok(LiveAnswer {
            session_id,
            sdp: created.transport.sdp,
            model,
        })
    }

    pub(super) async fn hang_up(&self, key: &VoiceKey, session_id: &str) -> Result<(), VoiceError> {
        let path = wire::hang_up_path(session_id);
        send(self.post(key, &path, self.config.hang_up_timeout)?).await?;
        Ok(())
    }

    pub(super) async fn transcribe(
        &self,
        key: &VoiceKey,
        recording: Recording,
    ) -> Result<String, VoiceError> {
        let boundary = format!("mainframe-{}", nanoid::nanoid!(32));
        let form = wire::transcription_form(
            &boundary,
            &recording.file_name(),
            recording.media_type(),
            recording.bytes(),
        );
        drop(recording);
        let request = self
            .post(
                key,
                wire::TRANSCRIPTIONS_PATH,
                self.config.transcribe_timeout,
            )?
            .header(
                CONTENT_TYPE,
                format!("multipart/form-data; boundary={boundary}"),
            )
            .body(form);
        let reply: wire::Transcription = parse(send(request).await?).await?;
        Ok(reply.text.trim().to_owned())
    }

    fn post(
        &self,
        key: &VoiceKey,
        path: &str,
        timeout: Duration,
    ) -> Result<RequestBuilder, VoiceError> {
        let http = self.http.as_ref().ok_or(VoiceError::ProviderUnavailable)?;
        let bearer = Zeroizing::new(format!("Bearer {}", key.expose()));
        let mut header = HeaderValue::from_str(&bearer).map_err(|_| VoiceError::KeyRejected)?;
        header.set_sensitive(true);
        Ok(http
            .post(format!("{}{path}", self.config.base_url))
            .timeout(timeout)
            .header(AUTHORIZATION, header))
    }
}

async fn send(request: RequestBuilder) -> Result<Response, VoiceError> {
    let response = request.send().await.map_err(transport)?;
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let failure: wire::Failure = parse(response).await.unwrap_or_default();
    let error = refusal(status, &failure.error);
    tracing::warn!(
        status = status.as_u16(),
        code = error.code(),
        "voice provider refused"
    );
    Err(error)
}

fn transport(error: reqwest::Error) -> VoiceError {
    if error.is_timeout() {
        return VoiceError::ProviderTimeout;
    }
    tracing::warn!(error = %error.without_url(), "voice provider unreachable");
    VoiceError::ProviderUnavailable
}

fn refusal(status: StatusCode, failure: &wire::FailureCode) -> VoiceError {
    // An empty balance is a 429 too, under a code of its own; only the type is shared.
    if failure.kind.as_deref() == Some("insufficient_quota") {
        return VoiceError::QuotaExceeded;
    }
    match (status, failure.code.as_deref()) {
        (_, Some("model_not_found")) => VoiceError::ModelUnavailable,
        (_, Some("insufficient_quota")) => VoiceError::QuotaExceeded,
        (StatusCode::UNAUTHORIZED, _) => VoiceError::KeyRejected,
        (StatusCode::NOT_FOUND, _) => VoiceError::ModelUnavailable,
        (StatusCode::TOO_MANY_REQUESTS, _) => VoiceError::RateLimited,
        (status, _) if status.is_client_error() => VoiceError::ProviderRefused,
        _ => VoiceError::ProviderUnavailable,
    }
}

async fn parse<T: DeserializeOwned>(mut response: Response) -> Result<T, VoiceError> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(transport)? {
        if body.len() + chunk.len() > MAX_REPLY_BYTES {
            return Err(VoiceError::ProviderUnavailable);
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).map_err(|_| VoiceError::ProviderUnavailable)
}
