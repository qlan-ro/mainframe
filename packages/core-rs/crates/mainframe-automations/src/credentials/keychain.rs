//! The OS keychain. Every call runs on a blocking thread, because it can wait
//! for a D-Bus round trip or an unlock prompt. `KeyringBackend` is the seam
//! tests stand in for: the `keyring` crate's own mock hands back a fresh,
//! unpersisted entry on every `Entry::new`, and this module opens one per call.

use std::sync::Arc;
use std::time::Duration;

use tokio::sync::Mutex;
use zeroize::Zeroizing;

use super::CredentialError;

/// One secret slot, addressed by label.
pub trait KeyringBackend: Send + Sync {
    fn get(&self, label: &str) -> Result<Option<String>, keyring::Error>;
    fn set(&self, label: &str, secret: &str) -> Result<(), keyring::Error>;
    /// Deleting an absent label is not an error.
    fn delete(&self, label: &str) -> Result<(), keyring::Error>;
}

/// Its own service namespace, separate from the Tauri shell's
/// `daemons.rs` remote-pairing-token entries.
const SERVICE: &str = "mainframe-automations";
const PROBE_PREFIX: &str = "__mainframe_probe__";
/// An unlock prompt nobody answers holds a call for as long as it is open.
pub(super) const ANSWER_TIMEOUT: Duration = Duration::from_secs(5);

pub(super) struct SystemKeyringBackend;

impl KeyringBackend for SystemKeyringBackend {
    fn get(&self, label: &str) -> Result<Option<String>, keyring::Error> {
        match keyring::Entry::new(SERVICE, label)?.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(err),
        }
    }

    fn set(&self, label: &str, secret: &str) -> Result<(), keyring::Error> {
        keyring::Entry::new(SERVICE, label)?.set_password(secret)
    }

    fn delete(&self, label: &str) -> Result<(), keyring::Error> {
        match keyring::Entry::new(SERVICE, label)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeychainState {
    Available,
    Locked,
    Unavailable,
}

pub(super) struct Keychain {
    backend: Arc<dyn KeyringBackend>,
    /// One call at a time: later ones queue behind an open prompt instead of
    /// raising more, and a write that answers late cannot overtake a newer one.
    turn: Arc<Mutex<()>>,
    /// Its own per process: macOS asks before one program reads an entry another left behind.
    probe_label: String,
}

impl Keychain {
    pub(super) fn new(backend: Arc<dyn KeyringBackend>) -> Self {
        Self {
            backend,
            turn: Arc::default(),
            probe_label: format!("{PROBE_PREFIX}{}", nanoid::nanoid!()),
        }
    }

    pub(super) async fn get(
        &self,
        label: &str,
    ) -> Result<Option<Zeroizing<String>>, CredentialError> {
        let label = label.to_string();
        self.run(move |backend| backend.get(&label))
            .await
            .map(|secret| secret.map(Zeroizing::new))
    }

    pub(super) async fn set(
        &self,
        label: &str,
        secret: Zeroizing<String>,
    ) -> Result<(), CredentialError> {
        self.probe().await?;
        let label = label.to_string();
        self.run(move |backend| backend.set(&label, &secret)).await
    }

    /// Succeeds only once the entry is gone: on macOS the `keyring` crate
    /// drops the result of the delete and reports success.
    pub(super) async fn delete(&self, label: &str) -> Result<(), CredentialError> {
        self.probe().await?;
        let key = label.to_string();
        self.run(move |backend| backend.delete(&key)).await?;
        if self.get(label).await?.is_some() {
            return Err(CredentialError::NotDeleted);
        }
        Ok(())
    }

    /// A round trip on a throwaway label, the only reliable way to learn
    /// whether the keychain works now.
    async fn probe(&self) -> Result<(), CredentialError> {
        let label = self.probe_label.clone();
        self.run(move |backend| {
            backend.set(&label, "probe")?;
            backend.delete(&label)
        })
        .await
    }

    pub(super) async fn state(&self) -> KeychainState {
        match self.probe().await {
            Ok(()) => KeychainState::Available,
            Err(CredentialError::Locked | CredentialError::Unanswered) => KeychainState::Locked,
            Err(_) => KeychainState::Unavailable,
        }
    }

    async fn run<T: Send + 'static>(
        &self,
        call: impl FnOnce(&dyn KeyringBackend) -> Result<T, keyring::Error> + Send + 'static,
    ) -> Result<T, CredentialError> {
        let answer = async {
            let turn = self.turn.clone().lock_owned().await;
            let backend = self.backend.clone();
            tokio::task::spawn_blocking(move || {
                let _turn = turn;
                call(backend.as_ref())
            })
            .await
        };
        match tokio::time::timeout(ANSWER_TIMEOUT, answer).await {
            Err(_) => Err(CredentialError::Unanswered),
            Ok(Ok(result)) => result.map_err(|err| classify(&err)),
            Ok(Err(err)) => {
                tracing::error!(error = %err, "keychain call did not finish");
                Err(CredentialError::Unavailable)
            }
        }
    }
}

fn classify(err: &keyring::Error) -> CredentialError {
    match err {
        keyring::Error::NoStorageAccess(source) | keyring::Error::PlatformFailure(source) => {
            let locked = is_locked(&source.to_string(), &format!("{source:?}"));
            tracing::warn!(error = %source, locked, "keychain access failed");
            if locked {
                CredentialError::Locked
            } else {
                CredentialError::Unavailable
            }
        }
        // Display only: the Debug form of `BadEncoding` holds the stored bytes.
        other => CredentialError::Keychain(other.to_string()),
    }
}

/// `keyring` reports a locked macOS keychain as a general platform failure and
/// keeps the platform error types to itself, so their text has to tell.
fn is_locked(display: &str, debug: &str) -> bool {
    // User cancelled, authorization failed, interaction not allowed.
    const MAC_CODES: [&str; 3] = ["code: -128,", "code: -25293,", "code: -25308,"];
    const SECRET_SERVICE: [&str; 2] = ["object locked", "unlock prompt was dismissed"];
    SECRET_SERVICE.iter().any(|text| display.contains(text))
        || MAC_CODES.iter().any(|code| debug.contains(code))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn platform_errors_are_told_apart_by_their_text() {
        for (display, debug, locked) in [
            ("Secret Service: object locked", "Locked", true),
            (
                "Secret Service: unlock prompt was dismissed",
                "Prompt",
                true,
            ),
            (
                "User interaction is not allowed.",
                r#"Error { code: -25308, message: "User interaction is not allowed." }"#,
                true,
            ),
            (
                "No keychain is available.",
                r#"Error { code: -25291, message: "No keychain is available." }"#,
                false,
            ),
            (
                "No DBus session or Secret Service provider found",
                "Unavailable",
                false,
            ),
        ] {
            assert_eq!(is_locked(display, debug), locked, "{display}");
        }
    }

    #[test]
    fn an_undecodable_entry_never_shows_its_bytes() {
        let err = classify(&keyring::Error::BadEncoding(b"s3cret".to_vec()));
        let shown = format!("{err} {err:?}");
        assert!(!shown.contains("115, 51"), "leaked: {shown}");
    }
}
