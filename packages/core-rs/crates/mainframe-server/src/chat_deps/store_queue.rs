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
) -> Result<bool, SeamError> {
    let (chat_id, input) = (chat_id.to_owned(), input.clone());
    db.call_blocking(move |d| {
        mainframe_db::idle_compaction_queue::put_task_result(d.connection(), &chat_id, &input)
    })
    .map_err(SeamError::new)
}

/// Removes a row: one its provider took, or one it `discard`s unsent.
pub(super) fn take(db: &Db, chat_id: &str, uuid: &str, discard: bool) -> Result<bool, SeamError> {
    use mainframe_db::idle_compaction_queue::{discard as drop_row, remove};
    let (chat_id, uuid) = (chat_id.to_owned(), uuid.to_owned());
    let take = if discard { drop_row } else { remove };
    db.call_blocking(move |d| take(d.connection(), &chat_id, &uuid))
        .map_err(SeamError::new)
}

/// See [`ChatStore::idle_queue_withdraw_result`].
pub(super) fn withdraw_result(
    db: &Db,
    chat_id: &str,
    read: &QueuedInput,
    task_id: &str,
    rest: Option<&QueuedInput>,
) -> Result<Option<String>, SeamError> {
    let (chat_id, read, task_id) = (chat_id.to_owned(), read.clone(), task_id.to_owned());
    let rest = rest.cloned();
    db.call_blocking(move |d| {
        use mainframe_db::idle_compaction_queue::withdraw_result;
        let attempt = read.attempt.as_deref();
        withdraw_result(
            d.connection(),
            &chat_id,
            &read.uuid,
            attempt,
            &task_id,
            rest.as_ref(),
        )
    })
    .map_err(SeamError::new)
}

/// Runs `call` with `chat_id` on the daemon's database.
pub(super) fn on_chat<T: Send + 'static>(
    db: &Db,
    chat_id: &str,
    call: impl FnOnce(&mainframe_db::DatabaseManager, &str) -> Result<T, mainframe_db::DbError>
    + Send
    + 'static,
) -> Result<T, SeamError> {
    let chat_id = chat_id.to_owned();
    db.call_blocking(move |d| call(d, &chat_id))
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
