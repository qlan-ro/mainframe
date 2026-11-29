//! The maintenance queue's compare-and-set put-back, kept out of `store.rs`.
use super::*;
use mainframe_db::idle_compaction_queue::QueuedInput;

/// See [`ChatStore::idle_queue_put_back`].
pub(super) fn put_back(db: &Db, chat_id: &str, input: &QueuedInput) -> Result<bool, SeamError> {
    let (chat_id, input) = (chat_id.to_owned(), input.clone());
    db.call_blocking(move |d| {
        mainframe_db::idle_compaction_queue::put_back(d.connection(), &chat_id, &input)
    })
    .map_err(SeamError::new)
}
