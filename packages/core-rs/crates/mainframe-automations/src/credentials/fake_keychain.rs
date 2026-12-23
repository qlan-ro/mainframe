//! A keychain in memory that can be locked or absent.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use mainframe_types::sync::LockExt as _;

use super::KeychainState;
pub use super::keychain::KeyringBackend;

/// Clones share their contents, as two boots share the OS keychain.
#[derive(Clone)]
pub struct FakeKeychain {
    entries: Arc<Mutex<BTreeMap<String, String>>>,
    state: Arc<Mutex<KeychainState>>,
    keeps_deleted: Arc<AtomicBool>,
    before_get: Arc<Mutex<Option<BeforeGet>>>,
}

type BeforeGet = Box<dyn FnOnce() + Send>;

impl Default for FakeKeychain {
    fn default() -> Self {
        Self {
            entries: Arc::default(),
            state: Arc::new(Mutex::new(KeychainState::Available)),
            keeps_deleted: Arc::default(),
            before_get: Arc::default(),
        }
    }
}

impl FakeKeychain {
    pub fn set_state(&self, state: KeychainState) {
        *self.state.lock_recover() = state;
    }

    /// Reports a delete as done and keeps the entry, as `keyring` can on macOS.
    pub fn keep_deleted(&self, keep: bool) {
        self.keeps_deleted.store(keep, Ordering::Release);
    }

    /// Runs `hook` on the blocking thread of the next read, before it answers.
    pub fn before_next_get(&self, hook: impl FnOnce() + Send + 'static) {
        *self.before_get.lock_recover() = Some(Box::new(hook));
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
        let hook = self.before_get.lock_recover().take();
        if let Some(hook) = hook {
            hook();
        }
        Ok(self.open()?.get(label).cloned())
    }

    fn set(&self, label: &str, secret: &str) -> Result<(), keyring::Error> {
        self.open()?.insert(label.to_string(), secret.to_string());
        Ok(())
    }

    fn delete(&self, label: &str) -> Result<(), keyring::Error> {
        let mut entries = self.open()?;
        if !self.keeps_deleted.load(Ordering::Acquire) {
            entries.remove(label);
        }
        Ok(())
    }
}
