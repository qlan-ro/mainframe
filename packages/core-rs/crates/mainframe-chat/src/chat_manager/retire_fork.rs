use super::*;
use tracing::warn;

impl ChatShared {
    /// Ends what is left of a fork that no session will start from again.
    pub(crate) fn retire_fork(&self, chat_id: &str) {
        if let Some(pending) = storage_event!(
            self, Some(chat_id);
            self.deps.get_pending_fork(chat_id)
        ) {
            storage_event!(
                self, Some(chat_id);
                self.deps.clear_pending_fork(chat_id)
            );
            let chat_id = chat_id.to_owned();
            let snapshot_dir = pending.snapshot_dir;
            tokio::spawn(async move {
                if let Err(err) = tokio::fs::remove_dir_all(&snapshot_dir).await
                    && err.kind() != std::io::ErrorKind::NotFound
                {
                    warn!(error = %err,
                        chat_id,
                        snapshot_dir,
                        "failed to remove a retired fork's snapshot directory"
                    );
                }
            });
        }
    }
}
