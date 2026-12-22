//! A keychain in memory that can be locked or absent.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard};

use mainframe_types::sync::LockExt as _;

use super::KeychainState;
pub use super::keychain::KeyringBackend;

/// Clones share their contents, as two boots share the OS keychain.
#[derive(Clone)]
pub struct FakeKeychain {
    entries: Arc<Mutex<BTreeMap<String, String>>>,
    state: Arc<Mutex<KeychainState>>,
}

impl Default for FakeKeychain {
    fn default() -> Self {
        Self {
            entries: Arc::default(),
            state: Arc::new(Mutex::new(KeychainState::Available)),
        }
    }
}

impl FakeKeychain {
    pub fn set_state(&self, state: KeychainState) {
        *self.state.lock_recover() = state;
    }

    pub fn labels(&self) -> Vec<String> {
        self.entries.lock_recover().keys().cloned().collect()
    }

    fn open(&self) -> Result<MutexGuard<'_, BTreeMap<String, String>>, keyring::Error> {
        // The Secret Service wording `keychain::is_locked` recognizes.
        match *self.state.lock_recover() {
            KeychainState::Available => Ok(self.entries.lock_recover()),
            KeychainState::Locked => Err(keyring::Error::NoStorageAccess(
                "Secret Service: object locked".into(),
            )),
            KeychainState::Unavailable => Err(keyring::Error::PlatformFailure(
                "No DBus session or Secret Service provider found".into(),
            )),
        }
    }
}

impl KeyringBackend for FakeKeychain {
    fn get(&self, label: &str) -> Result<Option<String>, keyring::Error> {
        Ok(self.open()?.get(label).cloned())
    }

    fn set(&self, label: &str, secret: &str) -> Result<(), keyring::Error> {
        self.open()?.insert(label.to_string(), secret.to_string());
        Ok(())
    }

    fn delete(&self, label: &str) -> Result<(), keyring::Error> {
        self.open()?.remove(label);
        Ok(())
    }
}
