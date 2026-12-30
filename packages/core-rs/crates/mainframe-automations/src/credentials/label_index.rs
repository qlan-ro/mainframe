//! Keychains cannot be enumerated on every platform, so the labels they hold
//! are listed in a small file beside the database. Labels only, never a value.

use std::collections::BTreeSet;
use std::path::PathBuf;

use tokio::sync::RwLock;

use super::CredentialError;

pub(super) struct LabelIndex {
    path: PathBuf,
    recovery_required: bool,
    labels: RwLock<BTreeSet<String>>,
}

impl LabelIndex {
    /// A malformed index is kept for recovery rather than replaced.
    pub(super) async fn load(path: PathBuf) -> Self {
        let labels = super::file_store::load_json_file(&path).await;
        Self {
            path,
            recovery_required: labels.is_none(),
            labels: RwLock::new(labels.unwrap_or_default()),
        }
    }

    pub(super) async fn contains(&self, label: &str) -> bool {
        self.labels.read().await.contains(label)
    }

    pub(super) async fn labels(&self) -> BTreeSet<String> {
        self.labels.read().await.clone()
    }

    /// Whether the label was new.
    pub(super) async fn insert(&self, label: &str) -> Result<bool, CredentialError> {
        self.update(|labels| labels.insert(label.to_string())).await
    }

    pub(super) async fn remove(&self, label: &str) -> Result<bool, CredentialError> {
        self.update(|labels| labels.remove(label)).await
    }

    async fn update(
        &self,
        change: impl FnOnce(&mut BTreeSet<String>) -> bool,
    ) -> Result<bool, CredentialError> {
        if self.recovery_required {
            return Err(CredentialError::RecoveryRequired);
        }
        let mut labels = self.labels.write().await;
        let mut next = labels.clone();
        if !change(&mut next) {
            return Ok(false);
        }
        let json = serde_json::to_string_pretty(&next)?;
        if let Some(parent) = self.path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        mainframe_runtime::fs::write_atomic(&self.path, json.as_bytes(), false)
            .await
            .map_err(|error| error.source)?;
        *labels = next;
        Ok(true)
    }
}
