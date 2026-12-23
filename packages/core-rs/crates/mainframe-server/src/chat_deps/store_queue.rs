//! The maintenance queue's writes, kept out of `store.rs`.
use super::*;
use mainframe_db::idle_compaction_queue::QueuedInput;

pub(super) fn idle_queue_chat_ids(db: &Db) -> Result<std::collections::HashSet<String>, SeamError> {
    db.call_blocking(|d| mainframe_db::idle_compaction_queue::chat_ids(d.connection()))
        .map_err(SeamError::new)
}

pub(super) fn chats_awaiting_decision(
    db: &Db,
) -> Result<std::collections::HashSet<String>, SeamError> {
    db.call_blocking(|d| mainframe_db::orchestration::chats_awaiting_decision(d.connection()))
        .map_err(SeamError::new)
}

pub(super) fn set_pause(db: &Db, chat_id: &str, reason: Option<&str>) -> Result<(), SeamError> {
    let (chat_id, reason) = (chat_id.to_owned(), reason.map(str::to_owned));
    db.call_blocking(move |d| {
        mainframe_db::idle_compaction_queue::set_pause(d.connection(), &chat_id, reason.as_deref())
    })
    .map_err(SeamError::new)
}

pub(super) fn put(db: &Db, chat_id: &str, input: &QueuedInput) -> Result<(), SeamError> {
    let (chat_id, input) = (chat_id.to_owned(), input.clone());
    db.call_blocking(move |d| {
        mainframe_db::idle_compaction_queue::put(d.connection(), &chat_id, &input)
    })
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

pub(super) fn reconcile_result(
    db: &Db,
    chat_id: &str,
    read: &QueuedInput,
    action: mainframe_db::idle_compaction_queue::ResultAction,
) -> Result<Option<mainframe_db::idle_compaction_queue::ResultChange>, SeamError> {
    let read = read.clone();
    on_chat(db, chat_id, move |d, id| {
        mainframe_db::idle_compaction_queue::reconcile_result(d.connection(), id, &read, action)
    })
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
