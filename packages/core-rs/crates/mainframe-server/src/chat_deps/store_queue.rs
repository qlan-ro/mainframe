//! The maintenance queue's compare-and-set put-back, kept out of `store.rs`.
use super::*;
use mainframe_db::idle_compaction_queue::QueuedInput;

pub(super) fn idle_queue_chat_ids(db: &Db) -> Result<std::collections::HashSet<String>, SeamError> {
    db.call_blocking(|d| mainframe_db::idle_compaction_queue::chat_ids(d.connection()))
        .map_err(SeamError::new)
}

/// See [`ChatStore::idle_queue_put_back`].
pub(super) fn put_back(db: &Db, chat_id: &str, input: &QueuedInput) -> Result<bool, SeamError> {
    let (chat_id, input) = (chat_id.to_owned(), input.clone());
    db.call_blocking(move |d| {
        mainframe_db::idle_compaction_queue::put_back(d.connection(), &chat_id, &input)
    })
    .map_err(SeamError::new)
}

pub(super) fn enqueue_task_result(
    db: &Db,
    chat_id: &str,
    input: &QueuedInput,
    task_ids: &[String],
) -> Result<bool, SeamError> {
    let (chat_id, input, task_ids) = (chat_id.to_owned(), input.clone(), task_ids.to_vec());
    db.call_blocking(move |d| {
        mainframe_db::idle_compaction_queue::put_task_result(
            d.connection(),
            &chat_id,
            &input,
            &task_ids,
        )
    })
    .map_err(SeamError::new)
}

pub(super) fn idle_queue_replace(
    db: &Db,
    chat_id: &str,
    previous: &str,
    input: &mainframe_db::idle_compaction_queue::QueuedInput,
) -> Result<bool, SeamError> {
    let (chat_id, previous, input) = (chat_id.to_owned(), previous.to_owned(), input.clone());
    db.call_blocking(move |d| {
        mainframe_db::idle_compaction_queue::replace(d.connection(), &chat_id, &previous, &input)
    })
    .map_err(SeamError::new)
}

pub(super) fn idle_queue_list(
    db: &Db,
    chat_id: &str,
) -> Result<Vec<mainframe_db::idle_compaction_queue::QueuedInput>, SeamError> {
    let chat_id = chat_id.to_owned();
    db.call_blocking(move |d| mainframe_db::idle_compaction_queue::list(d.connection(), &chat_id))
        .map_err(SeamError::new)
}
