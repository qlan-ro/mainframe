//! A keychain that is there but locked, next to a token that sits in the plaintext file.

use std::sync::atomic::AtomicBool;
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};

use tempfile::{TempDir, tempdir};

use super::boot::build_for_os;
use super::fake_keychain::FakeKeychain;
use super::keychain::ANSWER_TIMEOUT;
use super::keychain_tests::PromptingKeychain;
use super::secure_store_tests::{creds, legacy_file};
use super::{CredentialError, CredentialStore, KeychainState, SecureCredentialStore};

/// "github" is in the plaintext file and the keychain is locked.
async fn locked_on(os: &str) -> (Arc<SecureCredentialStore>, FakeKeychain, TempDir) {
    let dir = tempdir().unwrap();
    let file = legacy_file(dir.path()).await;
    file.set("github", creds("old")).await.unwrap();
    let keychain = FakeKeychain::default();
    keychain.set_state(KeychainState::Locked);
    let store = build_for_os(dir.path(), Arc::new(keychain.clone()), os).await;
    (store, keychain, dir)
}

#[tokio::test]
async fn a_locked_keychain_still_lets_a_token_in_the_file_be_renewed_there() {
    let (store, keychain, dir) = locked_on("linux").await;
    store.check_renewable("github").await.unwrap();
    let renewed = store.renew("github", &creds("old"), creds("new")).await;
    assert!(renewed.unwrap());
    let on_disk = legacy_file(dir.path()).await;
    assert_eq!(on_disk.get("github").await.unwrap(), Some(creds("new")));

    for refused in [
        store.check_renewable("notion").await,
        store.set("notion", creds("fresh")).await,
        store.set("github", creds("pasted")).await,
    ] {
        assert!(
            matches!(refused, Err(CredentialError::Locked)),
            "{refused:?}"
        );
    }
    assert_eq!(store.labels().await, ["github"]);

    keychain.set_state(KeychainState::Available);
    let restarted = build_for_os(dir.path(), Arc::new(keychain.clone()), "linux").await;
    assert_eq!(restarted.get("github").await.unwrap(), Some(creds("new")));
    assert!(restarted.plaintext_labels().await.is_empty());
}

#[tokio::test]
async fn a_locked_keychain_does_not_keep_an_entry_that_is_only_in_the_file() {
    let (store, keychain, dir) = locked_on("linux").await;
    store.delete("github").await.unwrap();
    assert!(store.labels().await.is_empty());
    let on_disk = legacy_file(dir.path()).await;
    assert!(on_disk.labels().await.is_empty());

    keychain.set_state(KeychainState::Available);
    store.set("ado", creds("kept")).await.unwrap();
    keychain.set_state(KeychainState::Locked);
    for label in ["ado", "unknown"] {
        let refused = store.delete(label).await;
        assert!(matches!(refused, Err(CredentialError::Locked)), "{label}");
    }
}

#[tokio::test]
async fn a_mac_with_a_locked_keychain_leaves_the_file_alone() {
    let (store, _keychain, dir) = locked_on("macos").await;
    for refused in [
        store.check_renewable("github").await,
        store
            .renew("github", &creds("old"), creds("new"))
            .await
            .map(|_| ()),
        store.delete("github").await,
    ] {
        assert!(
            matches!(refused, Err(CredentialError::Locked)),
            "{refused:?}"
        );
    }
    let on_disk = legacy_file(dir.path()).await;
    assert_eq!(on_disk.get("github").await.unwrap(), Some(creds("old")));
}

#[tokio::test]
async fn an_unanswered_prompt_counts_as_locked_for_a_token_in_the_file() {
    let dir = tempdir().unwrap();
    let file = legacy_file(dir.path()).await;
    file.set("github", creds("old")).await.unwrap();
    let (end, ended) = channel::<()>();
    let backend = PromptingKeychain {
        open: Arc::new(AtomicBool::new(true)),
        ended: Mutex::new(ended),
        deletes: Arc::default(),
    };

    tokio::time::pause();
    let calls = async {
        let store = build_for_os(dir.path(), Arc::new(backend), "linux").await;
        store.check_renewable("github").await?;
        let renewed = store.renew("github", &creds("old"), creds("new")).await?;
        let kept = store.get("github").await?;
        store.delete("github").await?;
        Ok::<_, CredentialError>((renewed, kept, store.labels().await))
    };
    let passing = async {
        loop {
            tokio::time::advance(ANSWER_TIMEOUT).await;
            tokio::task::yield_now().await;
        }
    };
    let outcome = tokio::select! {
        outcome = calls => outcome,
        () = passing => unreachable!(),
    };
    tokio::time::resume();
    assert_eq!(outcome.unwrap(), (true, Some(creds("new")), Vec::new()));
    drop(end);
}
