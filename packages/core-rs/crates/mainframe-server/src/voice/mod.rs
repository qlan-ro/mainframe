//! Voice paid by the user's own OpenAI key. The daemon holds the key, starts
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
pub use key::{KeyStoreUnavailable, MemoryKeyStore, VoiceKey, VoiceKeyStore};
pub use provider::VoiceConfig;
pub(crate) use recording::{MAX_RECORDING_BYTES, MAX_RECORDING_MS, Recording, RecordingInput};

pub(crate) use provider::LiveAnswer;
use provider::Provider;
use sessions::Sessions;

/// `voice-webrtc` offers are a few kilobytes.
const MAX_SDP_BYTES: usize = 64 * 1024;
const MAX_END_RETRY: Duration = Duration::from_secs(5 * 60);

pub struct VoiceService {
    keys: Arc<dyn VoiceKeyStore>,
    provider: Provider,
    live_limit: Duration,
    end_retry: Duration,
    sessions: Sessions,
    /// Held while a session starts, so each one ends its predecessor.
    turn: Mutex<()>,
}

impl Default for VoiceService {
    fn default() -> Self {
        Self::new(VoiceConfig::default(), Arc::new(MemoryKeyStore::default()))
    }
}

impl VoiceService {
    pub fn new(config: VoiceConfig, keys: Arc<dyn VoiceKeyStore>) -> Self {
        Self {
            keys,
            live_limit: config.live_limit,
            end_retry: config.end_retry,
            provider: Provider::new(config),
            sessions: Sessions::default(),
            turn: Mutex::default(),
        }
    }

    pub(crate) async fn has_key(&self) -> Result<bool, VoiceError> {
        Ok(self.with_keys(|keys| keys.get()).await?.is_some())
    }

    pub(crate) async fn set_key(&self, key: VoiceKey) -> Result<(), VoiceError> {
        self.with_keys(move |keys| keys.set(key)).await
    }

    /// Forgets the key and ends the session it is paying for.
    pub(crate) async fn clear_key(self: &Arc<Self>) -> Result<(), VoiceError> {
        self.with_keys(|keys| keys.clear()).await?;
        let service = Arc::clone(self);
        detached(async move {
            let _turn = service.turn.lock().await;
            service.end_running().await;
            Ok(())
        })
        .await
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
        let key = self.require_key().await?;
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
        let key = self.require_key().await?;
        self.provider.transcribe(&key, recording).await
    }

    pub(crate) fn live_limit(&self) -> Duration {
        self.live_limit
    }

    async fn require_key(&self) -> Result<VoiceKey, VoiceError> {
        self.with_keys(|keys| keys.get())
            .await?
            .ok_or(VoiceError::NoKey)
    }

    /// Off the async threads: a keychain-backed store may block on a prompt.
    async fn with_keys<T: Send + 'static>(
        &self,
        run: impl FnOnce(&dyn VoiceKeyStore) -> Result<T, KeyStoreUnavailable> + Send + 'static,
    ) -> Result<T, VoiceError> {
        let keys = Arc::clone(&self.keys);
        tokio::task::spawn_blocking(move || run(keys.as_ref()))
            .await
            .map_err(|_| VoiceError::KeyStore)?
            .map_err(|_| VoiceError::KeyStore)
    }

    async fn end_running(self: &Arc<Self>) {
        for session_id in self.sessions.running() {
            if let Err(error) = self.end(&session_id).await {
                tracing::debug!(session_id, code = error.code(), "voice session ends later");
            }
        }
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
        let limit = self.live_limit;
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
