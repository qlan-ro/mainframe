//! The keychain-backed store, driven through `build_with_backend` over a fake keychain: choosing it
//! at boot, migrating the plaintext file into it, and what survives a restart.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use super::boot::build_with_backend;
use super::keyring_store::KeyringBackend;
use super::{
    CredentialError, CredentialKind, CredentialStore, Credentials, FileCredentialStore,
    RefreshingCredentialStore,
};
use crate::engine::test_support::fake_clock;
use crate::triggers::webhook::ensure_webhook_secret;

/// Clones share their secrets, as two boots share the OS keychain.
#[derive(Clone, Default)]
struct FakeKeychain {
    secrets: Arc<Mutex<BTreeMap<String, String>>>,
    unusable: bool,
    /// Labels the keychain will not hand over, or not store.
    unreadable: Option<&'static str>,
    unwritable: Option<&'static str>,
    stall: Arc<Stall>,
}

/// Holds the write of the token `stalled` until `released`.
#[derive(Default)]
struct Stall {
    entered: AtomicBool,
    released: AtomicBool,
}

impl FakeKeychain {
    fn secrets(
        &self,
    ) -> Result<std::sync::MutexGuard<'_, BTreeMap<String, String>>, keyring::Error> {
        if self.unusable {
            return Err(keyring::Error::NoStorageAccess("no keychain (fake)".into()));
        }
        Ok(self.secrets.lock().unwrap())
    }
}

impl KeyringBackend for FakeKeychain {
    fn get(&self, label: &str) -> Result<Option<String>, keyring::Error> {
        if self.unreadable == Some(label) {
            return Err(keyring::Error::NoStorageAccess("refused (fake)".into()));
        }
        Ok(self.secrets()?.get(label).cloned())
    }

    fn set(&self, label: &str, secret: &str) -> Result<(), keyring::Error> {
        if self.unwritable == Some(label) {
            return Err(keyring::Error::NoStorageAccess("refused (fake)".into()));
        }
        if secret.contains("stalled") {
            self.stall.entered.store(true, Ordering::SeqCst);
            while !self.stall.released.load(Ordering::SeqCst) {
                std::thread::yield_now();
            }
        }
        self.secrets()?
            .insert(label.to_string(), secret.to_string());
        Ok(())
    }

    fn delete(&self, label: &str) -> Result<(), keyring::Error> {
        self.secrets()?.remove(label);
        Ok(())
    }
}

fn creds(token: &str) -> Credentials {
    Credentials {
        kind: CredentialKind::Token,
        token: token.to_string(),
        extra: None,
        refresh_token: None,
        expires_at: None,
    }
}

#[tokio::test]
async fn a_usable_keychain_adopts_the_plaintext_file_and_keeps_its_labels_across_boots() {
    let dir = tempfile::tempdir().unwrap();
    let legacy_path = dir.path().join("automation-credentials.json");
    let keychain = FakeKeychain::default();
    let first_boot = build_with_backend(dir.path(), keychain.clone()).await;
    assert!(
        first_boot.labels().await.is_empty(),
        "a fresh install starts empty"
    );

    let legacy = FileCredentialStore::load(legacy_path.clone()).await;
    legacy.set("ado", creds("pat-1")).await.unwrap();
    legacy.set("notion", creds("secret-1")).await.unwrap();
    let store = build_with_backend(dir.path(), keychain.clone()).await;
    assert_eq!(store.get("ado").await.unwrap(), Some(creds("pat-1")));
    assert_eq!(store.get("notion").await.unwrap(), Some(creds("secret-1")));
    assert!(
        !legacy_path.exists(),
        "no plaintext copy may outlive the migration"
    );

    store.set("github", creds("ghp_1")).await.unwrap();
    store.delete("ado").await.unwrap();
    assert_eq!(store.get("ado").await.unwrap(), None);
    let held: Vec<String> = keychain.secrets().unwrap().keys().cloned().collect();
    assert_eq!(
        held,
        ["github", "notion"],
        "a deleted credential leaves the keychain"
    );

    let rebooted = build_with_backend(dir.path(), keychain.clone()).await;
    assert_eq!(rebooted.labels().await, ["github", "notion"]);
    assert_eq!(rebooted.get("github").await.unwrap(), Some(creds("ghp_1")));

    // Only indexed labels are read, so a label nobody stored never prompts for the keychain.
    let unindexed = serde_json::to_string(&creds("stray")).unwrap();
    keychain.set("stray", &unindexed).unwrap();
    assert_eq!(rebooted.get("stray").await.unwrap(), None);
}

#[tokio::test]
async fn an_unusable_keychain_falls_back_to_the_file_store() {
    let dir = tempfile::tempdir().unwrap();
    let keychain = FakeKeychain {
        unusable: true,
        ..FakeKeychain::default()
    };
    let store = build_with_backend(dir.path(), keychain).await;
    store.set("notion", creds("secret")).await.unwrap();

    let reopened = FileCredentialStore::load(dir.path().join("automation-credentials.json")).await;
    assert_eq!(reopened.get("notion").await.unwrap(), Some(creds("secret")));
}

/// A label left in the file after its move would overwrite a newer keychain value at the next boot.
#[tokio::test]
async fn a_half_finished_migration_leaves_only_the_labels_still_to_move() {
    let dir = tempfile::tempdir().unwrap();
    let legacy_path = dir.path().join("automation-credentials.json");
    let legacy = FileCredentialStore::load(legacy_path.clone()).await;
    for label in ["ado", "notion"] {
        legacy.set(label, creds("old")).await.unwrap();
    }

    let mut keychain = FakeKeychain {
        unwritable: Some("notion"),
        ..FakeKeychain::default()
    };
    let store = build_with_backend(dir.path(), keychain.clone()).await;
    store.set("ado", creds("new")).await.unwrap();
    let left = FileCredentialStore::load(legacy_path.clone()).await;
    assert_eq!(left.labels().await, ["notion"]);

    keychain.unwritable = None;
    let store = build_with_backend(dir.path(), keychain).await;
    assert_eq!(store.get("ado").await.unwrap(), Some(creds("new")));
    assert_eq!(store.get("notion").await.unwrap(), Some(creds("old")));
    assert!(!legacy_path.exists());
}

/// A new secret would replace the one every sender already signs with.
#[tokio::test]
async fn a_webhook_secret_the_keychain_will_not_hand_over_is_never_replaced() {
    let dir = tempfile::tempdir().unwrap();
    let mut keychain = FakeKeychain::default();
    let boot = async |keychain: FakeKeychain| {
        let store = build_with_backend(dir.path(), keychain).await;
        Arc::new(RefreshingCredentialStore::new(store, fake_clock()))
    };
    let secret = ensure_webhook_secret(&boot(keychain.clone()).await, "hook-1")
        .await
        .unwrap();

    keychain.unreadable = Some("webhook:hook-1");
    let refused = ensure_webhook_secret(&boot(keychain.clone()).await, "hook-1").await;
    assert!(refused.is_err());

    keychain.unreadable = None;
    let again = ensure_webhook_secret(&boot(keychain.clone()).await, "hook-1").await;
    assert_eq!(again.unwrap(), secret);

    let label = "webhook:hook-1".to_string();
    let garbled = keychain.secrets.clone();
    garbled.lock().unwrap().insert(label, "{broken".to_string());
    let malformed = ensure_webhook_secret(&boot(keychain).await, "hook-1").await;
    assert!(matches!(malformed, Err(CredentialError::Malformed(_))));
}

/// A keychain write cannot be stopped once it starts, only outlived.
#[tokio::test]
async fn an_abandoned_write_never_lands_on_top_of_a_newer_one() {
    let dir = tempfile::tempdir().unwrap();
    let keychain = FakeKeychain::default();
    let store = build_with_backend(dir.path(), keychain.clone()).await;
    let store = Arc::new(RefreshingCredentialStore::new(store, fake_clock()));

    let write = |token: &'static str| {
        let store = store.clone();
        tokio::spawn(async move { store.set("github", creds(token)).await })
    };
    let abandoned = write("stalled");
    while !keychain.stall.entered.load(Ordering::SeqCst) {
        tokio::task::yield_now().await;
    }
    abandoned.abort();
    assert!(abandoned.await.unwrap_err().is_cancelled());

    let newer = write("newer");
    tokio::task::yield_now().await;
    keychain.stall.released.store(true, Ordering::SeqCst);
    newer.await.unwrap().unwrap();
    assert_eq!(store.get("github").await.unwrap(), Some(creds("newer")));
}
