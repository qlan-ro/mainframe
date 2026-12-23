//! The adapter catalogs a client receives the moment it connects.

use mainframe_types::adapter::{AdapterInfo, CatalogSource};
use mainframe_types::events::DaemonEvent;

/// Events replayed to a client the moment it connects. Only probed catalogs
/// carry a live model list worth replaying; a fallback/unprobed adapter is
/// skipped unless it carries a fork signal (see below).
pub(super) fn build_connect_replay_events(snapshots: &[AdapterInfo]) -> Vec<DaemonEvent> {
    snapshots
        .iter()
        .filter_map(|s| {
            // A version-gated capability (Codex's `fork`) or its
            // unavailable-reason is worth replaying even for an adapter whose
            // catalog never made it past the fallback seed, not only when the
            // catalog was probed.
            let probed = matches!(s.catalog_source, Some(CatalogSource::Probed));
            let has_fork_signal = s.capabilities.fork || s.fork_unavailable_reason.is_some();
            if !probed && !has_fork_signal {
                return None;
            }
            let models_revision = s.models_revision?;
            Some(DaemonEvent::AdapterModelsUpdated {
                adapter_id: s.id.clone(),
                models: s.models.clone(),
                models_revision,
                installed: Some(s.installed),
                capabilities: Some(s.capabilities),
                fork_unavailable_reason: s.fork_unavailable_reason.clone(),
                executable_source: s.executable_source,
            })
        })
        .collect()
}
