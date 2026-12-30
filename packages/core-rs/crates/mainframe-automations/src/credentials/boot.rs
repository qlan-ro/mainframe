//! Builds the daemon's credential store and moves an existing plaintext file
//! into the keychain. Doing that at boot, not on a per-label miss, means the
//! file is gone as soon as possible rather than lingering for the life of the
//! process.

use std::path::Path;
use std::sync::Arc;

use super::keychain::{Keychain, KeychainState, KeyringBackend, SystemKeyringBackend};
use super::secure_store::SecureCredentialStore;

const LABELS_INDEX_FILE: &str = "automation-credentials-labels.json";
const LEGACY_FILE: &str = "automation-credentials.json";

pub async fn build_credential_store(data_dir: &Path) -> Arc<SecureCredentialStore> {
    build_for_os(
        data_dir,
        Arc::new(SystemKeyringBackend),
        std::env::consts::OS,
    )
    .await
}

/// A store as on a computer that may lack a keychain.
#[cfg(any(test, feature = "testkit"))]
pub async fn build_with_backend(
    data_dir: &Path,
    backend: Arc<dyn KeyringBackend>,
) -> Arc<SecureCredentialStore> {
    build_for_os(data_dir, backend, "linux").await
}

/// Every Mac has a keychain, so one that looks missing there was switched off
/// and must not open the plaintext file.
pub async fn build_for_os(
    data_dir: &Path,
    backend: Arc<dyn KeyringBackend>,
    os: &str,
) -> Arc<SecureCredentialStore> {
    let store = SecureCredentialStore::load(
        Keychain::new(backend),
        data_dir.join(LABELS_INDEX_FILE),
        data_dir.join(LEGACY_FILE),
        os != "macos",
    )
    .await;
    match store.keychain_state().await {
        KeychainState::Available => {
            store.adopt_plaintext().await;
            tracing::info!("OS keychain backend active");
        }
        state => tracing::warn!(?state, "OS keychain cannot be used right now"),
    }
    Arc::new(store)
}
