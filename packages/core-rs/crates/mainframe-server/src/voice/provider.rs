//! The calls to OpenAI. Failures leave here as `VoiceError` codes; the
//! provider's body is read only for its machine code and never passed on.

use std::time::Duration;

use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, HeaderValue};
use reqwest::{Client, Method, RequestBuilder, Response, StatusCode};
use serde::de::DeserializeOwned;
use zeroize::Zeroizing;

use super::error::VoiceError;
use super::key::VoiceKey;
use super::recording::Recording;
use super::{sideband, wire};

const MAX_REPLY_BYTES: usize = 1024 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

/// The only place the voice key is sent.
const PROVIDER: &str = "https://api.openai.com";

/// Where a request goes, and what the voice key has to be allowed for.
pub(super) fn provider_address(path: &str) -> String {
    format!("{PROVIDER}{path}")
}

pub struct VoiceConfig {
    /// A local server that plays the provider.
    #[cfg(any(test, feature = "test-support"))]
    pub stand_in: Option<String>,
    pub live_timeout: Duration,
    pub transcribe_timeout: Duration,
    pub end_timeout: Duration,
    /// The first wait before an unconfirmed end is tried again. It doubles.
    pub end_retry: Duration,
    /// How long one Live session may run.
    pub live_limit: Duration,
    /// How much longer the daemon waits, so a client that is there ends its session first and says why.
    pub limit_grace: Duration,
}

impl Default for VoiceConfig {
    fn default() -> Self {
        Self {
            #[cfg(any(test, feature = "test-support"))]
            stand_in: None,
            live_timeout: Duration::from_secs(20),
            transcribe_timeout: Duration::from_secs(90),
            end_timeout: Duration::from_secs(10),
            end_retry: Duration::from_secs(1),
            live_limit: Duration::from_secs(30 * 60),
            limit_grace: Duration::from_secs(60),
        }
    }
}

impl VoiceConfig {
    fn address(&self, path: &str) -> String {
        #[cfg(any(test, feature = "test-support"))]
        if let Some(stand_in) = &self.stand_in {
            return format!("{stand_in}{path}");
        }
        provider_address(path)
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
            // The sideband is a WebSocket upgrade, which HTTP/2 does not have.
            .http1_only()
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

    pub(super) async fn end_live(
        &self,
        key: &VoiceKey,
        session_id: &str,
    ) -> Result<(), VoiceError> {
        let limit = self.config.end_timeout;
        let attach = self.request(Method::GET, key, &wire::attach_path(session_id), limit)?;
        tokio::time::timeout(limit, sideband::end_session(attach))
            .await
            .unwrap_or(Err(VoiceError::ProviderTimeout))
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
        self.request(Method::POST, key, path, timeout)
    }

    fn request(
        &self,
        method: Method,
        key: &VoiceKey,
        path: &str,
        timeout: Duration,
    ) -> Result<RequestBuilder, VoiceError> {
        let http = self.http.as_ref().ok_or(VoiceError::ProviderUnavailable)?;
        let bearer = Zeroizing::new(format!("Bearer {}", key.expose()));
        let mut header = HeaderValue::from_str(&bearer).map_err(|_| VoiceError::KeyRejected)?;
        header.set_sensitive(true);
        Ok(http
            .request(method, self.config.address(path))
            .timeout(timeout)
            .header(AUTHORIZATION, header))
    }
}

async fn send(request: RequestBuilder) -> Result<Response, VoiceError> {
    let response = request.send().await.map_err(transport)?;
    if response.status().is_success() {
        return Ok(response);
    }
    Err(refused(response).await)
}

pub(super) async fn refused(response: Response) -> VoiceError {
    let status = response.status();
    let failure: wire::Failure = parse(response).await.unwrap_or_default();
    let error = refusal(status, &failure.error);
    tracing::warn!(
        status = status.as_u16(),
        code = error.code(),
        "voice provider refused"
    );
    error
}

pub(super) fn transport(error: reqwest::Error) -> VoiceError {
    if error.is_timeout() {
        return VoiceError::ProviderTimeout;
    }
    tracing::warn!(error = %error.without_url(), "voice provider unreachable");
    VoiceError::ProviderUnavailable
}

fn refusal(status: StatusCode, failure: &wire::FailureCode) -> VoiceError {
    if failure.is_out_of_credit() {
        return VoiceError::QuotaExceeded;
    }
    if failure.is_missing_model() {
        return VoiceError::ModelUnavailable;
    }
    match status {
        StatusCode::UNAUTHORIZED => VoiceError::KeyRejected,
        StatusCode::NOT_FOUND => VoiceError::ModelUnavailable,
        StatusCode::TOO_MANY_REQUESTS => VoiceError::RateLimited,
        StatusCode::BAD_REQUEST if failure.is_bad_audio() => VoiceError::UnsupportedAudio,
        status if status.is_client_error() => VoiceError::ProviderRefused,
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
