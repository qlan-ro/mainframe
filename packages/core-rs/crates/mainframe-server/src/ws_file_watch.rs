//! Per-connection file-watch bookkeeping (lives inside the connection's own
//! state, guarded by that connection's mutex) plus subscribe-path resolution:
//! resolving a client-supplied path to an absolute, containment-validated path,
//! with the chat→project ownership check.

use std::collections::{HashMap, HashSet};

use crate::ctx::AppCtx;
use mainframe_services::files::FileWatcherService;

use crate::path_utils::resolve_writable_path;

#[derive(Hash, PartialEq, Eq)]
struct WatchKey {
    path: String,
    project_id: Option<String>,
    chat_id: Option<String>,
}

impl WatchKey {
    fn new(path: &str, project_id: Option<&str>, chat_id: Option<&str>) -> Self {
        Self {
            path: path.into(),
            project_id: project_id.map(str::to_owned),
            chat_id: chat_id.map(str::to_owned),
        }
    }
}

/// Per-client file-watch state. Tracks the resolved absolute paths this client
/// watches and maps a composite key → resolved path.
#[derive(Default)]
pub struct WsFileWatch {
    file_subscriptions: HashSet<String>,
    requested_to_resolved: HashMap<WatchKey, String>,
}

impl WsFileWatch {
    /// Keep the requested spelling so a replacement link stays observable.
    pub async fn subscribe(
        &mut self,
        requested_path: &str,
        absolute_path: &str,
        file_watcher: &FileWatcherService,
        project_id: Option<&str>,
        chat_id: Option<&str>,
    ) -> Option<(String, String)> {
        match tokio::fs::metadata(absolute_path).await {
            Ok(meta) if meta.is_file() => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            _ => return None,
        }
        let resolved = absolute_path.to_owned();

        if !self.file_subscriptions.contains(&resolved) {
            if !file_watcher.subscribe(&resolved, absolute_path) {
                return None;
            }
            self.file_subscriptions.insert(resolved.clone());
        }
        let key = WatchKey::new(requested_path, project_id, chat_id);
        if let Some(old) = self.requested_to_resolved.insert(key, resolved.clone()) {
            self.release_if_unused(&old, file_watcher);
        }
        Some((requested_path.to_string(), resolved))
    }

    /// Remove the watch registered under this composite key. No-op if unknown.
    pub fn unsubscribe(
        &mut self,
        requested_path: &str,
        file_watcher: &FileWatcherService,
        project_id: Option<&str>,
        chat_id: Option<&str>,
    ) {
        let key = WatchKey::new(requested_path, project_id, chat_id);
        let Some(resolved) = self.requested_to_resolved.remove(&key) else {
            return;
        };
        self.release_if_unused(&resolved, file_watcher);
    }

    fn release_if_unused(&mut self, resolved: &str, file_watcher: &FileWatcherService) {
        if self
            .requested_to_resolved
            .values()
            .all(|path| path != resolved)
            && self.file_subscriptions.remove(resolved)
        {
            file_watcher.unsubscribe(resolved);
        }
    }

    /// Drop every watch this client holds (on socket close).
    pub(crate) fn unsubscribe_all(&mut self, file_watcher: &FileWatcherService) {
        for path in self.file_subscriptions.drain() {
            file_watcher.unsubscribe(&path);
        }
        self.requested_to_resolved.clear();
    }
}

/// Rejects unknown chats and missing worktrees before relative-path containment checks.
pub(crate) async fn resolve_subscribe_base(
    ctx: &AppCtx,
    project_id: &str,
    chat_id: Option<&str>,
) -> Option<String> {
    match ctx.resolve_scope(project_id, chat_id).await {
        Ok(scope) => Some(scope.path),
        Err(err) => {
            tracing::debug!(chat_id, error = %err, "file subscription scope unavailable");
            None
        }
    }
}

/// Resolve a relative path within the subscription base.
pub(crate) async fn validate_relative(base: &str, requested_path: &str) -> Option<String> {
    resolve_writable_path(base, requested_path).await?;
    Some(
        std::path::Path::new(base)
            .join(requested_path)
            .to_str()?
            .to_owned(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn file_subscription_rejects_unknown_chat_but_accepts_project_scope() {
        let ctx = AppCtx::test_ctx();
        let project = ctx
            .core
            .db
            .call(|db| db.projects.create("/workspace", None))
            .await
            .unwrap();
        assert_eq!(
            resolve_subscribe_base(&ctx, &project.id, Some("unknown")).await,
            None
        );
        assert_eq!(
            resolve_subscribe_base(&ctx, &project.id, None).await,
            Some(project.path)
        );
    }
}

#[cfg(test)]
#[path = "ws_file_watch_lifecycle_tests.rs"]
mod lifecycle_tests;
