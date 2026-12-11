//! Task results in the queue: their tasks' delivery moves with their rows.

use super::{QueuedInput, put};
use crate::DbError;
use rusqlite::{Connection, params};

/// Queues a task result and marks its owed tasks `queued`; `false` writes nothing.
pub fn put_task_result(
    db: &Connection,
    chat_id: &str,
    input: &QueuedInput,
) -> Result<bool, DbError> {
    let tx = db.unchecked_transaction()?;
    put(&tx, chat_id, input)?;
    let settled = settle(&tx, chat_id, input, "owed", "queued")?;
    if settled == 0 {
        return Ok(false);
    }
    tx.commit()?;
    Ok(true)
}

pub(super) fn settle(
    db: &Connection,
    chat_id: &str,
    input: &QueuedInput,
    from: &str,
    to: &str,
) -> Result<usize, DbError> {
    let now = mainframe_types::time::now_iso8601();
    let mut updated = 0;
    for result in input.result_tasks() {
        updated += db.execute(
            "UPDATE delegated_tasks SET delivery=?4, updated_at=?5
             WHERE id=?1 AND parent_chat_id=?2 AND delivery=?3",
            params![result.task_id, chat_id, from, to, now],
        )?;
    }
    Ok(updated)
}

/// Takes `task_id`'s result out of the unsent row `uuid` and acknowledges the
/// task in one transaction: the row goes, or `rest` replaces it when it
/// carried more. `false` changes nothing: the row is gone or went out.
pub fn withdraw_result(
    db: &Connection,
    chat_id: &str,
    uuid: &str,
    task_id: &str,
    rest: Option<&QueuedInput>,
) -> Result<bool, DbError> {
    const UNSENT: &str = "chat_id=?1 AND uuid=?2 AND IFNULL(json_extract(payload,'$.delivery'),'') \
        NOT IN ('unconfirmed','resend_scheduled')";
    let tx = db.unchecked_transaction()?;
    let taken = match rest {
        None => tx.execute(
            &format!("DELETE FROM idle_compaction_queue WHERE {UNSENT}"),
            params![chat_id, uuid],
        )?,
        Some(rest) => tx.execute(
            &format!("UPDATE idle_compaction_queue SET payload=?3 WHERE {UNSENT}"),
            params![chat_id, uuid, serde_json::to_string(rest)?],
        )?,
    };
    let acknowledged = tx.execute(
        "UPDATE delegated_tasks SET delivery='acknowledged', updated_at=?3
         WHERE id=?1 AND parent_chat_id=?2 AND delivery='queued'",
        params![task_id, chat_id, mainframe_types::time::now_iso8601()],
    )?;
    if taken == 0 || acknowledged == 0 {
        return Ok(false);
    }
    tx.commit()?;
    Ok(true)
}
