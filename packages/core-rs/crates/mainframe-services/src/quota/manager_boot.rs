//! Rehydrating the quota state from the blobs persisted before the last exit.

use std::collections::{HashMap, HashSet};

use mainframe_types::adapter::ProviderQuota;
use mainframe_types::sync::LockExt as _;

use super::super::keying::compute_quota_key;
use super::{QUOTA_CATEGORY, QuotaManager, get_current_blob};

impl QuotaManager {
    /// Rehydrate persisted blobs. The newest-observed per adapter is the default
    /// current one; when a registered resolver names a concrete identity with a
    /// persisted blob, that blob wins instead (#268 F2 boot selection). A store
    /// failure is logged and boots with no persisted quota.
    pub async fn load_from_disk(&self) {
        // Bind the persistence writer to the boot runtime rather than to
        // whichever runtime the first ingest happens to run on.
        self.persister.start_writer();
        let stored = match self.settings.get_by_category(QUOTA_CATEGORY).await {
            Ok(stored) => stored,
            Err(err) => {
                tracing::warn!(error = %err, category = QUOTA_CATEGORY, "failed to load persisted quota blobs");
                HashMap::new()
            }
        };
        let mut adapters: HashSet<String> = HashSet::new();
        {
            let mut st = self.state.lock_recover();
            for (key, value) in stored {
                // serde requires `observedAt` and `modelWindows`, so a partial blob is skipped too.
                let Ok(blob) = serde_json::from_str::<ProviderQuota>(&value) else {
                    tracing::warn!(key = %key, "discarding unparseable persisted quota blob");
                    continue;
                };
                st.blobs.insert(key.clone(), blob.clone());
                let Some(adapter_id) = adapter_id_from_key(&key) else {
                    continue;
                };
                adapters.insert(adapter_id.to_string());
                let is_newer = get_current_blob(&st, adapter_id)
                    .is_none_or(|current| blob.observed_at > current.observed_at);
                if is_newer {
                    let adapter_id = adapter_id.to_string();
                    st.current_key.insert(adapter_id.clone(), key.clone());
                    if let Some(identity) = &blob.account_identity {
                        st.last_known_identity.insert(adapter_id, identity.clone());
                    }
                }
            }
        }
        for adapter_id in adapters {
            self.apply_boot_identity(&adapter_id).await;
        }
    }

    /// If a resolver names a concrete identity whose blob is persisted, make it the
    /// current blob (overriding the newest-observed fallback). A transient/absent
    /// resolution leaves the fallback in place.
    async fn apply_boot_identity(&self, adapter_id: &str) {
        let Some(identity) = self.identities.refresh(adapter_id).await else {
            return;
        };
        let key = compute_quota_key(adapter_id, Some(&identity));
        let mut st = self.state.lock_recover();
        if st.blobs.contains_key(&key) {
            st.current_key.insert(adapter_id.to_string(), key);
            st.last_known_identity
                .insert(adapter_id.to_string(), identity);
        }
    }
}

/// The adapter id: every key is `<adapter>:<identity>`.
fn adapter_id_from_key(key: &str) -> Option<&str> {
    key.split_once(':')
        .map(|(adapter_id, _)| adapter_id)
        .filter(|adapter_id| !adapter_id.is_empty())
}
