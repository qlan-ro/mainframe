//! GitHub hands a token out once per sign-in. When it cannot be saved, because
//! the keychain is locked or the plaintext file is not accepted yet, it waits
//! here in memory for the next poll of the same sign-in.

use tokio::sync::Mutex;

use super::AutomationsEngine;
use crate::credentials::{CredentialError, Credentials};

/// As long as GitHub keeps a device code.
const HELD_MS: i64 = 15 * 60 * 1000;

struct Held {
    device_code: String,
    label: String,
    creds: Credentials,
    until_ms: i64,
}

#[derive(Default)]
pub(super) struct UnsavedSignIn(Mutex<Option<Held>>);

impl AutomationsEngine {
    /// Saves the token of a finished sign-in, or keeps it for
    /// [`Self::retry_sign_in`].
    pub async fn finish_sign_in(
        &self,
        device_code: &str,
        label: &str,
        creds: Credentials,
    ) -> Result<(), CredentialError> {
        let held = Held {
            device_code: device_code.to_string(),
            label: label.to_string(),
            creds,
            until_ms: self.clock.now().timestamp_millis() + HELD_MS,
        };
        *self.unsaved_sign_in.0.lock().await = Some(held);
        self.retry_sign_in(device_code).await.unwrap_or(Ok(()))
    }

    /// Saves the token kept for this sign-in; `None` when there is none.
    pub async fn retry_sign_in(&self, device_code: &str) -> Option<Result<(), CredentialError>> {
        let mut slot = self.unsaved_sign_in.0.lock().await;
        let now_ms = self.clock.now().timestamp_millis();
        slot.take_if(|held| held.until_ms <= now_ms);
        let held = slot
            .as_ref()
            .filter(|held| held.device_code == device_code)?;
        let saved = self.credentials.set(&held.label, held.creds.clone()).await;
        if saved.is_ok() {
            *slot = None;
        }
        Some(saved)
    }
}
