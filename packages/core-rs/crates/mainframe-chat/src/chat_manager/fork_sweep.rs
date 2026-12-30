use super::*;

impl ChatManager {
    /// An interrupted fork or project removal can leave snapshots without a chat to retire them.
    pub async fn sweep_unreferenced_fork_snapshots(&self) {
        let root = self.shared.deps.fork_snapshots_dir();
        let mut entries = match tokio::fs::read_dir(&root).await {
            Ok(entries) => entries,
            // Nothing has ever been pinned — the directory doesn't exist yet.
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return,
            Err(err) => {
                tracing::warn!(error = %err,
                    root,
                    "failed to list the snapshots directory"
                );
                return;
            }
        };
        let mut next = next_snapshot_path(&mut entries, &root).await;
        if next.is_none() {
            return;
        }

        let mut referenced = std::collections::HashSet::new();
        for chat in storage_event!(self.shared, self.shared.deps.chats_list_all()) {
            if let Some(pending) =
                storage_event!(self.shared, self.shared.deps.get_pending_fork(&chat.id))
            {
                referenced.insert(pending.snapshot_dir);
            }
        }

        while let Some(path) = next {
            if !referenced.contains(&path) {
                remove_snapshot(&path).await;
            }
            next = next_snapshot_path(&mut entries, &root).await;
        }
    }
}

async fn next_snapshot_path(entries: &mut tokio::fs::ReadDir, root: &str) -> Option<String> {
    match entries.next_entry().await {
        Ok(entry) => entry.map(|entry| entry.path().to_string_lossy().into_owned()),
        Err(err) => {
            tracing::warn!(error = %err, root, "failed to read an entry");
            None
        }
    }
}

async fn remove_snapshot(path: &str) {
    if let Err(err) = tokio::fs::remove_dir_all(path).await {
        tracing::warn!(error = %err, path, "failed to remove an unreferenced snapshot directory");
    } else {
        tracing::info!(path, "removed an unreferenced snapshot directory");
    }
}
