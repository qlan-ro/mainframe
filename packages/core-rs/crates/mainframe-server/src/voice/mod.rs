//! Voice paid by the user's own OpenAI key. The daemon holds the key, starts
//! and ends Live sessions, and transcribes recordings; Live audio flows
//! between the device and OpenAI and never through here.

mod error;
pub(crate) mod gate;
mod key;
mod provider;
mod recording;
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

/// `voice-webrtc` offers are a few kilobytes.
const MAX_SDP_BYTES: usize = 64 * 1024;

struct ActiveSession {
    id: String,
    /// The key it was started with, so replacing the key cannot strand it.
    key: VoiceKey,
}

pub struct VoiceService {
    keys: Arc<dyn VoiceKeyStore>,
    provider: Provider,
    live_limit: Duration,
    /// Held while a session starts or ends, so there is never more than one.
    active: Mutex<Option<ActiveSession>>,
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
            provider: Provider::new(config),
            active: Mutex::default(),
        }
    }

    pub(crate) async fn has_key(&self) -> Result<bool, VoiceError> {
        Ok(self.with_keys(|keys| keys.get()).await?.is_some())
    }

    pub(crate) async fn set_key(&self, key: VoiceKey) -> Result<(), VoiceError> {
        self.with_keys(move |keys| keys.set(key)).await
    }

    /// Forgets the key and ends the session it is paying for.
    pub(crate) async fn clear_key(&self) -> Result<(), VoiceError> {
        self.with_keys(|keys| keys.clear()).await?;
        let mut active = self.active.lock().await;
        self.end_active(&mut active).await;
        Ok(())
    }

    pub(crate) async fn active_session(&self) -> Option<String> {
        self.active.lock().await.as_ref().map(|s| s.id.clone())
    }

    /// Ends the running session, if any, then starts one for `offer`.
    pub(crate) async fn start_live(
        self: &Arc<Self>,
        offer: &str,
    ) -> Result<LiveAnswer, VoiceError> {
        if !offer.starts_with("v=0") || offer.len() > MAX_SDP_BYTES {
            return Err(VoiceError::InvalidRequest);
        }
        let key = self.require_key().await?;
        let mut active = self.active.lock().await;
        self.end_active(&mut active).await;
        let answer = self.provider.start_live(&key, offer).await?;
        tracing::info!(
            session_id = answer.session_id,
            model = answer.model,
            "voice session started"
        );
        *active = Some(ActiveSession {
            id: answer.session_id.clone(),
            key,
        });
        self.end_at_limit(answer.session_id.clone());
        Ok(answer)
    }

    pub(crate) async fn end_live(&self, session_id: &str) -> Result<(), VoiceError> {
        let mut active = self.active.lock().await;
        if active
            .as_ref()
            .is_none_or(|session| session.id != session_id)
        {
            return Err(VoiceError::SessionNotFound);
        }
        self.end_active(&mut active).await;
        Ok(())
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

    async fn end_active(&self, active: &mut Option<ActiveSession>) {
        let Some(session) = active.take() else {
            return;
        };
        // The device also closes its own connection, so a refusal here is not the caller's failure.
        match self.provider.hang_up(&session.key, &session.id).await {
            Ok(()) => tracing::info!(session_id = session.id, "voice session ended"),
            Err(error) => {
                tracing::warn!(
                    session_id = session.id,
                    code = error.code(),
                    "voice hang-up refused"
                );
            }
        }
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
            if service.end_live(&session_id).await.is_ok() {
                tracing::info!(session_id, "voice session reached its limit");
            }
        });
    }
}
