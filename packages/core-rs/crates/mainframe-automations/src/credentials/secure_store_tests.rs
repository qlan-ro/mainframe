//! The daemon's store over a fake keychain: adopting the plaintext file, what survives a restart,
//! and what a locked or missing keychain answers.

use std::path::Path;
use std::sync::Arc;

use tempfile::{TempDir, tempdir};

use super::boot::{build_for_os, build_with_backend};
use super::fake_keychain::{FakeKeychain, KeyringBackend};
use super::{
    CredentialError, CredentialStore, Credentials, FileCredentialStore, KeychainState, SecretValue,
    SecureCredentialStore,
};

pub(super) fn creds(token: &str) -> Credentials {
    Credentials::token(token.to_string())
}

async fn boot(dir: &Path, keychain: &FakeKeychain) -> Arc<SecureCredentialStore> {
    build_with_backend(dir, Arc::new(keychain.clone())).await
}

pub(super) async fn legacy_file(dir: &Path) -> FileCredentialStore {
    FileCredentialStore::load(dir.join("automation-credentials.json")).await
}

/// A store on a computer whose keychain is in `state`.
async fn store_with(state: KeychainState) -> (Arc<SecureCredentialStore>, FakeKeychain, TempDir) {
    let dir = tempdir().unwrap();
    let keychain = FakeKeychain::default();
    keychain.set_state(state);
    (boot(dir.path(), &keychain).await, keychain, dir)
}

#[tokio::test]
async fn a_usable_keychain_adopts_the_plaintext_file_and_keeps_its_labels_across_boots() {
    let dir = tempdir().unwrap();
    let keychain = FakeKeychain::default();
    assert!(boot(dir.path(), &keychain).await.labels().await.is_empty());

    let legacy = legacy_file(dir.path()).await;
    legacy.set("ado", creds("pat-1")).await.unwrap();
    legacy.set("notion", creds("secret-1")).await.unwrap();
    let store = boot(dir.path(), &keychain).await;
    assert_eq!(store.get("ado").await.unwrap(), Some(creds("pat-1")));
    assert_eq!(store.get("notion").await.unwrap(), Some(creds("secret-1")));
    assert!(
        !dir.path().join("automation-credentials.json").exists(),
        "no plaintext copy may outlive the migration"
    );

    store.set("github", creds("ghp_1")).await.unwrap();
    store.delete("ado").await.unwrap();
    assert_eq!(store.get("ado").await.unwrap(), None);
    assert_eq!(keychain.labels(), ["github", "notion"]);

    let rebooted = boot(dir.path(), &keychain).await;
    assert_eq!(rebooted.labels().await, ["github", "notion"]);
    assert_eq!(rebooted.get("github").await.unwrap(), Some(creds("ghp_1")));

    // Only indexed labels are read, so a label nobody stored never prompts for the keychain.
    let unindexed = serde_json::to_string(&creds("stray")).unwrap();
    keychain.set("stray", &unindexed).unwrap();
    assert_eq!(rebooted.get("stray").await.unwrap(), None);
}

#[tokio::test]
async fn a_keychain_that_cannot_be_read_is_an_error_and_never_reads_as_absent() {
    let (store, keychain, _dir) = store_with(KeychainState::Available).await;
    store.set("github", creds("ghp_1")).await.unwrap();

    keychain.set_state(KeychainState::Locked);
    assert_eq!(store.keychain_state().await, KeychainState::Locked);
    store.set_plaintext_accepted(true);
    for outcome in [
        store.get("github").await.map(|_| ()),
        store.set("github", creds("new")).await,
        store.set("fresh", creds("new")).await,
        store.delete("github").await,
    ] {
        assert!(
            matches!(outcome, Err(CredentialError::Locked)),
            "{outcome:?}"
        );
    }
    assert!(
        store.plaintext_labels().await.is_empty(),
        "locked never falls back to the file"
    );
    keychain.set_state(KeychainState::Unavailable);
    let missing = store.get("github").await;
    assert!(
        matches!(missing, Err(CredentialError::Unavailable)),
        "{missing:?}"
    );

    keychain.set_state(KeychainState::Available);
    assert_eq!(store.get("github").await.unwrap(), Some(creds("ghp_1")));
    assert_eq!(
        store.labels().await,
        ["github"],
        "a refused save leaves no label"
    );
}

#[tokio::test]
async fn without_a_keychain_a_save_needs_the_accepted_plaintext_file() {
    let dir = tempdir().unwrap();
    legacy_file(dir.path())
        .await
        .set("github", creds("old"))
        .await
        .unwrap();
    let keychain = FakeKeychain::default();
    keychain.set_state(KeychainState::Unavailable);
    let store = boot(dir.path(), &keychain).await;

    assert_eq!(store.get("github").await.unwrap(), Some(creds("old")));
    assert_eq!(store.plaintext_labels().await, ["github"]);
    for label in ["github", "notion"] {
        let refused = store.set(label, creds("new")).await.unwrap_err();
        assert_eq!(refused.code(), "plaintext_not_accepted");
    }
    // The issuer already killed the old token, so losing the new one would log the user out.
    store.check_renewable("github").await.unwrap();
    let old = creds("old");
    let renewed = store.renew("github", &old, creds("rotated")).await;
    assert!(renewed.unwrap());
    assert!(store.check_renewable("notion").await.is_err());
    assert_eq!(store.get("github").await.unwrap(), Some(creds("rotated")));

    store.set_plaintext_accepted(true);
    store.set("notion", creds("secret")).await.unwrap();
    let on_disk = legacy_file(dir.path()).await;
    assert_eq!(on_disk.get("notion").await.unwrap(), Some(creds("secret")));

    // The keychain comes back while the daemon runs: a new value must win over the file's copy.
    keychain.set_state(KeychainState::Available);
    store.set("notion", creds("newer")).await.unwrap();
    assert_eq!(store.get("notion").await.unwrap(), Some(creds("newer")));
    assert_eq!(store.plaintext_labels().await, ["github"]);
}

#[tokio::test]
async fn a_malformed_entry_is_an_error_that_does_not_quote_it() {
    let (store, keychain, _dir) = store_with(KeychainState::Available).await;
    store.set("github", creds("ghp_1")).await.unwrap();
    keychain
        .set("github", r#"{"kind":"token","token":17,"x":"s3cret"}"#)
        .unwrap();

    let err = store.get("github").await.unwrap_err();
    assert!(!format!("{err} {err:?}").contains("s3cret"), "{err:?}");
}

#[test]
fn a_secret_value_prints_nothing() {
    let value: SecretValue = serde_json::from_str(r#""s3cret""#).unwrap();
    assert_eq!(format!("{value:?}"), "[redacted]");
    assert_eq!(value.expose(), "s3cret");
}

#[tokio::test]
async fn a_renewal_never_brings_back_a_deleted_or_replaced_entry() {
    let (store, _keychain, _dir) = store_with(KeychainState::Available).await;
    let old = creds("old");
    assert!(!store.renew("github", &old, creds("new")).await.unwrap());
    assert_eq!(store.get("github").await.unwrap(), None);
    store.set("github", creds("pasted")).await.unwrap();
    assert!(!store.renew("github", &old, creds("new")).await.unwrap());
    assert_eq!(store.get("github").await.unwrap(), Some(creds("pasted")));
}

#[tokio::test]
async fn a_mac_never_saves_into_the_plaintext_file() {
    let dir = tempdir().unwrap();
    legacy_file(dir.path())
        .await
        .set("github", creds("old"))
        .await
        .unwrap();
    let keychain = FakeKeychain::default();
    keychain.set_state(KeychainState::Unavailable);
    let store = build_for_os(dir.path(), Arc::new(keychain.clone()), "macos").await;
    store.set_plaintext_accepted(true);

    assert!(!store.plaintext_accepted());
    let previous = creds("old");
    for outcome in [
        store.set("notion", creds("new")).await,
        store.check_renewable("github").await,
        store
            .renew("github", &previous, creds("new"))
            .await
            .map(|_| ()),
        store.delete("other").await,
    ] {
        assert!(
            matches!(outcome, Err(CredentialError::Unavailable)),
            "{outcome:?}"
        );
    }
    let on_disk = legacy_file(dir.path()).await;
    assert_eq!(on_disk.labels().await, ["github"]);
    assert_eq!(on_disk.get("github").await.unwrap(), Some(previous));
}

#[tokio::test]
async fn a_returning_keychain_ends_the_accepted_plaintext_file() {
    let (store, keychain, _dir) = store_with(KeychainState::Unavailable).await;
    let saves = async |token: &str| {
        store.set("github", creds(token)).await.unwrap();
        store.plaintext_accepted()
    };
    store.set_plaintext_accepted(true);
    assert!(saves("in the file").await);
    keychain.set_state(KeychainState::Available);
    assert!(!saves("in the keychain").await);
    keychain.set_state(KeychainState::Unavailable);
    let refused = store.set("github", creds("later")).await.unwrap_err();
    assert_eq!(refused.code(), "plaintext_not_accepted");
}

#[tokio::test]
async fn a_delete_reports_success_only_once_the_entry_is_gone() {
    let (store, keychain, dir) = store_with(KeychainState::Available).await;
    store.set("github", creds("ghp_1")).await.unwrap();
    keychain.keep_deleted(true);
    let refused = store.delete("github").await.unwrap_err();
    assert_eq!(refused.code(), "keychain_delete_failed");
    assert_eq!(store.labels().await, ["github"], "it stays listed");

    keychain.keep_deleted(false);
    // A lost index must not hide what the keychain still holds.
    std::fs::remove_file(dir.path().join("automation-credentials-labels.json")).unwrap();
    let store = boot(dir.path(), &keychain).await;
    store.delete("github").await.unwrap();
    assert!(!keychain.labels().contains(&"github".to_string()));
}

#[tokio::test]
async fn a_delete_takes_the_readable_copy_while_the_keychain_may_hold_an_older_one() {
    for (state, code) in [
        (KeychainState::Unavailable, "keychain_unavailable"),
        (KeychainState::Locked, "keychain_locked"),
    ] {
        let (store, keychain, _dir) = store_with(KeychainState::Available).await;
        store.set("github", creds("older")).await.unwrap();
        keychain.set_state(KeychainState::Unavailable);
        store.set_plaintext_accepted(true);
        store.set("github", creds("newer")).await.unwrap();

        keychain.set_state(state);
        let refused = store.delete("github").await.unwrap_err();
        assert_eq!(refused.code(), code);
        assert!(refused.to_string().contains("older value"), "{refused}");
        assert!(store.plaintext_labels().await.is_empty(), "{state:?}");
        assert_eq!(store.labels().await, ["github"], "it stays listed");

        keychain.set_state(KeychainState::Available);
        store.delete("github").await.unwrap();
        assert!(store.labels().await.is_empty());
        assert!(keychain.labels().is_empty());
    }
}
