//! The voice key: its form, and the credential store it comes from.

use std::fmt;
use std::sync::Arc;

use mainframe_automations::credentials::CredentialError;
use reqwest::Url;
use zeroize::Zeroizing;

use super::error::VoiceError;
use crate::credentials::{CredentialFailure, CredentialService, Refusal};

const KEY_CHARS: std::ops::RangeInclusive<usize> = 20..=512;

/// Never serialized, never printed, and wiped when dropped.
#[derive(Clone)]
pub struct VoiceKey(Zeroizing<String>);

impl VoiceKey {
    pub fn parse(raw: String) -> Option<Self> {
        let raw = Zeroizing::new(raw);
        let key = raw.trim();
        let valid = KEY_CHARS.contains(&key.len()) && key.bytes().all(|b| b.is_ascii_graphic());
        valid.then(|| Self(Zeroizing::new(key.to_owned())))
    }

    pub(super) fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for VoiceKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("VoiceKey(hidden)")
    }
}

/// The one stored voice key. `None` is a daemon without a credential store.
pub(super) struct StoredKey(pub(super) Option<Arc<CredentialService>>);

impl StoredKey {
    fn service(&self) -> Result<&CredentialService, VoiceError> {
        self.0.as_deref().ok_or(VoiceError::KeyStore)
    }

    pub(super) async fn exists(&self) -> Result<bool, VoiceError> {
        Ok(self.service()?.has_voice_key().await?)
    }

    pub(super) async fn delete(&self) -> Result<(), VoiceError> {
        Ok(self.service()?.delete_voice_key().await?)
    }

    /// The key, for a request to `address`.
    pub(super) async fn read(&self, address: &str) -> Result<VoiceKey, VoiceError> {
        let url = Url::parse(address).map_err(|_| VoiceError::KeyStore)?;
        let value = self.service()?.voice_key(&url).await?;
        VoiceKey::parse(value.expose().to_owned()).ok_or(VoiceError::KeyStore)
    }
}

impl From<Refusal> for VoiceError {
    fn from(refusal: Refusal) -> Self {
        match refusal {
            Refusal::Missing => Self::NoKey,
            Refusal::WrongHost => Self::KeyWrongHost,
            Refusal::Locked => Self::KeyLocked,
            _ => Self::KeyStore,
        }
    }
}

impl From<CredentialFailure> for VoiceError {
    fn from(failure: CredentialFailure) -> Self {
        match failure {
            CredentialFailure::Storage(CredentialError::Locked | CredentialError::Unanswered) => {
                Self::KeyLocked
            }
            failure => {
                tracing::error!(error = %failure, "voice key store failed");
                Self::KeyStore
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RAW: &str = "sk-test-0123456789abcdefghij";

    #[test]
    fn debug_output_hides_the_key() {
        let key = VoiceKey::parse(RAW.into()).unwrap();
        assert_eq!(format!("{key:?}"), "VoiceKey(hidden)");
        assert_eq!(format!("{:?}", Some(&key)), "Some(VoiceKey(hidden))");
    }

    /// Reading freed memory needs `unsafe`, so this pins the type that wipes on
    /// drop and that the wipe empties the key.
    #[test]
    fn the_key_is_wiped_by_a_zeroizing_owner() {
        fn wipes_on_drop<T: zeroize::ZeroizeOnDrop>(_: &T) {}
        let mut key = VoiceKey::parse(RAW.into()).unwrap();
        wipes_on_drop(&key.0);
        zeroize::Zeroize::zeroize(&mut key.0);
        assert_eq!(key.expose(), "");
    }

    #[test]
    fn only_a_plausible_key_is_accepted() {
        assert_eq!(VoiceKey::parse(format!("  {RAW}\n")).unwrap().expose(), RAW);
        for bad in ["", "short", "sk-test-0123456789\nInjected: header"] {
            assert!(VoiceKey::parse(bad.into()).is_none(), "{bad:?}");
        }
        assert!(VoiceKey::parse("k".repeat(513)).is_none());
    }
}
