//! The keychain-backed store, driven through `build_with_backend` over a fake keychain: choosing it
//! at boot, migrating the plaintext file into it, and what survives a restart.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use super::boot::build_with_backend;
use super::keyring_store::KeyringBackend;
use super::{CredentialKind, CredentialStore, Credentials, FileCredentialStore};

/// Clones share their secrets, as two boots share the OS keychain.
#[derive(Clone, Default)]
struct FakeKeychain {
    secrets: Arc<Mutex<BTreeMap<String, String>>>,
    unusable: bool,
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
        Ok(self.secrets()?.get(label).cloned())
    }

    fn set(&self, label: &str, secret: &str) -> Result<(), keyring::Error> {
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
    assert_eq!(store.get("ado").await, Some(creds("pat-1")));
    assert_eq!(store.get("notion").await, Some(creds("secret-1")));
    assert!(
        !legacy_path.exists(),
        "no plaintext copy may outlive the migration"
    );

    store.set("github", creds("ghp_1")).await.unwrap();
    store.delete("ado").await.unwrap();
    assert_eq!(store.get("ado").await, None);
    let held: Vec<String> = keychain.secrets().unwrap().keys().cloned().collect();
    assert_eq!(
        held,
        ["github", "notion"],
        "a deleted credential leaves the keychain"
    );

    let rebooted = build_with_backend(dir.path(), keychain.clone()).await;
    assert_eq!(rebooted.labels().await, ["github", "notion"]);
    assert_eq!(rebooted.get("github").await, Some(creds("ghp_1")));

    // Only indexed labels are read, so a label nobody stored never prompts for the keychain.
    let unindexed = serde_json::to_string(&creds("stray")).unwrap();
    keychain.set("stray", &unindexed).unwrap();
    assert_eq!(rebooted.get("stray").await, None);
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
    assert_eq!(reopened.get("notion").await, Some(creds("secret")));
}
