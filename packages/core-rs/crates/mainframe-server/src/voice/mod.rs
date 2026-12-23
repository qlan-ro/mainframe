//! Voice paid by the user's own OpenAI key. The key is a credential of the
//! store in `credentials`, which only a signed approval can set. This starts
//! and ends Live sessions, and transcribes recordings; Live audio flows
//! between the device and OpenAI and never through here.

mod error;
pub(crate) mod gate;
mod key;
mod provider;
mod recording;
mod sessions;
mod sideband;
mod wire;

use std::sync::{Arc, Weak};
use std::time::Duration;

use tokio::sync::Mutex;

pub use error::VoiceError;
pub(crate) use key::VoiceKey;
pub use provider::VoiceConfig;
pub(crate) use recording::{MAX_RECORDING_BYTES, MAX_RECORDING_MS, Recording, RecordingInput};

use crate::credentials::CredentialService;
use key::StoredKey;
pub(crate) use provider::LiveAnswer;
use provider::{Provider, provider_address};
use sessions::Sessions;

/// `voice-webrtc` offers are a few kilobytes.
const MAX_SDP_BYTES: usize = 64 * 1024;
const MAX_END_RETRY: Duration = Duration::from_secs(5 * 60);

pub struct VoiceService {
    key: StoredKey,
    provider: Provider,
    live_limit: Duration,
    limit_grace: Duration,
    end_retry: Duration,
    sessions: Sessions,
    /// Held while a session starts, so each one ends its predecessor.
    turn: Mutex<()>,
}

impl VoiceService {
    pub fn new(config: VoiceConfig, credentials: Option<Arc<CredentialService>>) -> Self {
        Self {
            key: StoredKey(credentials),
            live_limit: config.live_limit,
            limit_grace: config.limit_grace,
            end_retry: config.end_retry,
            provider: Provider::new(config),
            sessions: Sessions::default(),
            turn: Mutex::default(),
        }
    }

    pub(crate) async fn has_key(&self) -> Result<bool, VoiceError> {
        self.key.exists().await
    }

    /// Deletes the key and ends the session it is paying for. The session ends
    /// even while a locked keychain keeps the key.
    pub(crate) async fn clear_key(self: &Arc<Self>) -> Result<(), VoiceError> {
        let deleted = self.key.delete().await;
        self.end_sessions().await;
        deleted
    }

    pub(crate) async fn end_sessions(self: &Arc<Self>) {
        let service = Arc::clone(self);
        let ending = detached(async move {
            let _turn = service.turn.lock().await;
            service.end_running().await;
            Ok(())
        });
        if let Err(error) = ending.await {
            tracing::error!(code = error.code(), "voice sessions were not ended");
        }
    }

    /// The last session started, unless its end is confirmed.
    pub(crate) fn active_session(&self) -> Option<String> {
        self.sessions.latest()
    }

    /// Ends the running session, if any, then starts one for `offer`.
    pub(crate) async fn start_live(
        self: &Arc<Self>,
        offer: String,
    ) -> Result<LiveAnswer, VoiceError> {
        if !offer.starts_with("v=0") || offer.len() > MAX_SDP_BYTES {
            return Err(VoiceError::InvalidRequest);
        }
        let service = Arc::clone(self);
        detached(async move { service.replace_live(&offer).await }).await
    }

    async fn replace_live(self: &Arc<Self>, offer: &str) -> Result<LiveAnswer, VoiceError> {
        let _turn = self.turn.lock().await;
        let key = self.key_for(wire::LIVE_SESSIONS_PATH).await?;
        // Not waited for: OpenAI takes up to six seconds to answer for a session that is closing already.
        for session_id in self.sessions.running() {
            let service = Arc::clone(self);
            tokio::spawn(async move { service.end(&session_id).await });
        }
        let answer = self.provider.start_live(&key, offer).await?;
        tracing::info!(
            session_id = answer.session_id,
            model = answer.model,
            "voice session started"
        );
        self.sessions.add(answer.session_id.clone(), key);
        self.end_at_limit(answer.session_id.clone());
        Ok(answer)
    }

    /// An error means the end is not confirmed. The service keeps trying.
    pub(crate) async fn end_live(self: &Arc<Self>, session_id: String) -> Result<(), VoiceError> {
        let service = Arc::clone(self);
        detached(async move { service.end(&session_id).await }).await
    }

    pub(crate) async fn transcribe(&self, recording: Recording) -> Result<String, VoiceError> {
        let key = self.key_for(wire::TRANSCRIPTIONS_PATH).await?;
        self.provider.transcribe(&key, recording).await
    }

    pub(crate) fn live_limit(&self) -> Duration {
        self.live_limit
    }

    async fn key_for(&self, path: &str) -> Result<VoiceKey, VoiceError> {
        self.key.read(&provider_address(path)).await
    }

    async fn end_running(self: &Arc<Self>) {
        let running = self.sessions.running();
        let endings = running.iter().map(async |session_id| {
            if let Err(error) = self.end(session_id).await {
                tracing::debug!(session_id, code = error.code(), "voice session ends later");
            }
        });
        futures_util::future::join_all(endings).await;
    }

    async fn end(self: &Arc<Self>, session_id: &str) -> Result<(), VoiceError> {
        let ended = self.try_end(session_id).await;
        if ended.is_err() && self.sessions.claim_retry(session_id) {
            self.keep_ending(session_id.to_owned());
        }
        ended
    }

    async fn try_end(&self, session_id: &str) -> Result<(), VoiceError> {
        let key = self
            .sessions
            .key_of(session_id)
            .ok_or(VoiceError::SessionNotFound)?;
        self.provider
            .end_live(&key, session_id)
            .await
            .inspect_err(|error| {
                tracing::warn!(session_id, code = error.code(), "voice session not ended");
            })?;
        self.sessions.remove(session_id);
        tracing::info!(session_id, "voice session ended");
        Ok(())
    }

    fn keep_ending(self: &Arc<Self>, session_id: String) {
        let service: Weak<Self> = Arc::downgrade(self);
        let mut wait = self.end_retry;
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(wait).await;
                let Some(service) = service.upgrade() else {
                    return;
                };
                match service.try_end(&session_id).await {
                    Ok(()) | Err(VoiceError::SessionNotFound) => return,
                    Err(_) => wait = (wait * 2).min(MAX_END_RETRY),
                }
            }
        });
    }

    /// The client ends its session at the limit; this covers one that is gone.
    fn end_at_limit(self: &Arc<Self>, session_id: String) {
        let service: Weak<Self> = Arc::downgrade(self);
        let limit = self.live_limit + self.limit_grace;
        tokio::spawn(async move {
            tokio::time::sleep(limit).await;
            let Some(service) = service.upgrade() else {
                return;
            };
            if service.end(&session_id).await.is_ok() {
                tracing::info!(session_id, "voice session reached its limit");
            }
        });
    }
}

/// Runs to the end even when the caller hangs up, so no paid session is started and then lost.
async fn detached<T: Send + 'static>(
    work: impl Future<Output = Result<T, VoiceError>> + Send + 'static,
) -> Result<T, VoiceError> {
    tokio::spawn(work)
        .await
        .unwrap_or(Err(VoiceError::ProviderUnavailable))
}
