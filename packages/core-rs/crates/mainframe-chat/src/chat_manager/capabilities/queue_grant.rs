use super::*;

/// The worker's current access grant for the project workspace it serves.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QueueGrant {
    /// Access holds; `epoch` changes only when the grant is revoked and given again.
    Active {
        epoch: u64,
    },
    Ended,
    /// No usable answer: hold queued prompts and ask again later.
    Unavailable,
}

/// Answers whether a queued prompt may be admitted or dispatched. Installed
/// only on a project-workspace daemon; without it the queue is unguarded.
pub trait QueueGrantPort: Send + Sync {
    fn check(&self) -> BoxFuture<'_, QueueGrant>;
}
