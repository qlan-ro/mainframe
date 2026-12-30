//! A keychain that takes its time: a slow answer blocks nobody, and an unlock prompt nobody answers
//! ends as locked.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tempfile::tempdir;

use super::CredentialStore;
use super::boot::build_with_backend;
use super::fake_keychain::KeyringBackend;
use super::keychain::ANSWER_TIMEOUT;
use super::secure_store_tests::creds;

/// Answers a read only after the test lets it.
struct SlowKeychain(Mutex<Receiver<()>>);

impl KeyringBackend for SlowKeychain {
    fn get(&self, _label: &str) -> Result<Option<String>, keyring::Error> {
        let released = self.0.lock().unwrap().recv_timeout(Duration::from_secs(5));
        released.map_err(|err| keyring::Error::PlatformFailure(Box::new(err)))?;
        Ok(Some(serde_json::to_string(&creds("slow")).unwrap()))
    }
    fn set(&self, _label: &str, _secret: &str) -> Result<(), keyring::Error> {
        Ok(())
    }
    fn delete(&self, _label: &str) -> Result<(), keyring::Error> {
        Ok(())
    }
}

#[tokio::test(flavor = "current_thread")]
async fn a_waiting_keychain_does_not_hold_the_async_thread() {
    let dir = tempdir().unwrap();
    let (release, wait) = channel();
    let store = build_with_backend(dir.path(), Arc::new(SlowKeychain(Mutex::new(wait)))).await;
    store.set("github", creds("slow")).await.unwrap();

    // `join!` polls the read first, so a read that blocks this thread is never released.
    let (read, ()) = tokio::join!(store.get("github"), async { release.send(()).unwrap() });

    assert_eq!(read.unwrap(), Some(creds("slow")));
}

/// Never answers, as an unlock prompt nobody sees. The test ends it by
/// dropping the sender.
pub(super) struct PromptingKeychain {
    pub(super) open: Arc<AtomicBool>,
    pub(super) ended: Mutex<Receiver<()>>,
    pub(super) deletes: Arc<Mutex<Vec<String>>>,
}

impl PromptingKeychain {
    fn wait(&self) {
        if self.open.load(Ordering::SeqCst) {
            let _ = self.ended.lock().unwrap().recv();
        }
    }
}

impl KeyringBackend for PromptingKeychain {
    fn get(&self, _label: &str) -> Result<Option<String>, keyring::Error> {
        self.wait();
        Ok(None)
    }
    fn set(&self, _label: &str, _secret: &str) -> Result<(), keyring::Error> {
        self.wait();
        Ok(())
    }
    fn delete(&self, label: &str) -> Result<(), keyring::Error> {
        self.deletes.lock().unwrap().push(label.into());
        self.wait();
        Ok(())
    }
}

#[tokio::test]
async fn an_unanswered_prompt_ends_reads_and_deletes_and_nothing_is_deleted() {
    for delete in [false, true] {
        let dir = tempdir().unwrap();
        let (end, ended) = channel::<()>();
        let (open, deletes) = (Arc::<AtomicBool>::default(), Arc::default());
        let backend = PromptingKeychain {
            open: Arc::clone(&open),
            ended: Mutex::new(ended),
            deletes: Arc::clone(&deletes),
        };
        let store = build_with_backend(dir.path(), Arc::new(backend)).await;
        store.set("github", creds("t")).await.unwrap();
        deletes.lock().unwrap().clear();
        open.store(true, Ordering::SeqCst);

        tokio::time::pause();
        let call = async {
            if delete {
                store.delete("github").await
            } else {
                store.get("github").await.map(|_| ())
            }
        };
        let (outcome, ()) = tokio::join!(call, tokio::time::advance(ANSWER_TIMEOUT * 2));
        tokio::time::resume();
        assert_eq!(outcome.unwrap_err().code(), "keychain_locked");
        assert_eq!(*deletes.lock().unwrap(), Vec::<String>::new());
        assert_eq!(store.labels().await, ["github"]);
        drop(end);
    }
}

/// macOS asks before one program reads an entry another left behind.
#[tokio::test]
async fn each_store_probes_the_keychain_under_its_own_name() {
    let probed = async || {
        let dir = tempdir().unwrap();
        let deletes = Arc::<Mutex<Vec<String>>>::default();
        let backend = PromptingKeychain {
            open: Arc::default(),
            ended: Mutex::new(channel().1),
            deletes: Arc::clone(&deletes),
        };
        build_with_backend(dir.path(), Arc::new(backend)).await;
        let labels = deletes.lock().unwrap().clone();
        assert!(!labels.is_empty());
        labels
    };
    let (first, second) = (probed().await, probed().await);
    assert!(first.iter().all(|label| !second.contains(label)));
}
