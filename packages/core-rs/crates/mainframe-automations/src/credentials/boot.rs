//! Boot-time credential-store selection: prefer the OS keychain, fall back to
//! the legacy plaintext file when the keychain is unusable (headless Linux, no
//! secret-service running), and migrate an existing plaintext file into the
//! keychain the first time it becomes available — a one-shot move rather than a
//! permanent read-through, so a working keychain never leaves a live copy of a
//! secret sitting on disk after boot.
//!
//! Migrating at boot (not lazily on a per-label miss) means the plaintext
//! file is gone as soon as possible rather than lingering for the life of
//! the process. Each label leaves the file as it arrives in the keychain, so a
//! partial failure keeps only the labels the next boot still has to move.

use std::path::Path;
use std::sync::Arc;

use super::keyring_store::{
    KeyringBackend, KeyringCredentialStore, SystemKeyringBackend, off_thread,
};
use super::{CredentialError, CredentialStore, FileCredentialStore};

const LABELS_INDEX_FILE: &str = "automation-credentials-labels.json";
const LEGACY_FILE: &str = "automation-credentials.json";
const PROBE_LABEL: &str = "__mainframe_probe__";

/// Chooses and builds the store a daemon runs with for the rest of its
/// life, logging which backend won exactly once.
pub async fn build_credential_store(data_dir: &Path) -> Arc<dyn CredentialStore> {
    build_with_backend(data_dir, SystemKeyringBackend::new()).await
}

pub(super) async fn build_with_backend<B: KeyringBackend>(
    data_dir: &Path,
    backend: B,
) -> Arc<dyn CredentialStore> {
    let legacy_path = data_dir.join(LEGACY_FILE);
    let backend = Arc::new(backend);
    match off_thread(&backend, probe).await {
        Ok(()) => {
            let store =
                KeyringCredentialStore::load(backend, data_dir.join(LABELS_INDEX_FILE)).await;
            migrate_legacy_file(&store, &legacy_path).await;
            tracing::info!("OS keychain backend active");
            Arc::new(store)
        }
        Err(err) => {
            tracing::warn!(
                error = %err,
                "OS keychain unavailable, falling back to the \
                 0600 plaintext file store"
            );
            Arc::new(FileCredentialStore::load(legacy_path).await)
        }
    }
}

/// A cheap round trip on a throwaway label — the only reliable way to learn
/// whether the keychain backend actually works on this machine before
/// committing to it for the whole process lifetime.
fn probe<B: KeyringBackend>(backend: &B) -> Result<(), keyring::Error> {
    backend.set(PROBE_LABEL, "probe")?;
    backend.delete(PROBE_LABEL)
}

/// Moves every label from the legacy file into the keychain, then removes the
/// file once it is empty. A label left in the file after its move would
/// overwrite a newer keychain value on the next boot.
async fn migrate_legacy_file<B: KeyringBackend>(
    store: &KeyringCredentialStore<B>,
    legacy_path: &Path,
) {
    let legacy = FileCredentialStore::load(legacy_path.to_path_buf()).await;
    let labels = legacy.labels().await;
    if labels.is_empty() {
        return;
    }

    let mut migrated = 0usize;
    for label in &labels {
        match move_label(&legacy, store, label).await {
            Ok(()) => migrated += 1,
            Err(err) => tracing::error!(
                label,
                error = %err,
                "failed to migrate a stored credential into the keychain; leaving it \
                 in the plaintext file for the next boot to retry"
            ),
        }
    }

    if migrated != labels.len() {
        return;
    }
    match tokio::fs::remove_file(legacy_path).await {
        Ok(()) => tracing::info!(
            count = migrated,
            "migrated stored credentials from the plaintext file into the OS keychain"
        ),
        Err(err) => tracing::warn!(
            error = %err,
            "migrated credentials into the keychain but could not remove the old plaintext file"
        ),
    }
}

async fn move_label(
    from: &FileCredentialStore,
    to: &impl CredentialStore,
    label: &str,
) -> Result<(), CredentialError> {
    if let Some(creds) = from.get(label).await? {
        to.set(label, creds).await?;
    }
    from.delete(label).await
}
