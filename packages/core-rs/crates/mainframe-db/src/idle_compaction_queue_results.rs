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

/// Takes `task_id`'s result out of the unsent row `uuid`, as written by
/// `attempt`, and acknowledges the task in one transaction: the row goes, or
/// `rest` replaces it when it carried more. Returns the acknowledgement's
/// time; `None` changes nothing: the row is gone, moved on or went out.
pub fn withdraw_result(
    db: &Connection,
    chat_id: &str,
    uuid: &str,
    attempt: Option<&str>,
    task_id: &str,
    rest: Option<&QueuedInput>,
) -> Result<Option<String>, DbError> {
    const UNSENT: &str = "chat_id=?1 AND uuid=?2 AND IFNULL(json_extract(payload,'$.attempt'),'')=IFNULL(?3,'') \
        AND IFNULL(json_extract(payload,'$.delivery'),'') NOT IN ('unconfirmed','resend_scheduled')";
    let tx = db.unchecked_transaction()?;
    let taken = match rest {
        None => tx.execute(
            &format!("DELETE FROM idle_compaction_queue WHERE {UNSENT}"),
            params![chat_id, uuid, attempt],
        )?,
        Some(rest) => tx.execute(
            &format!("UPDATE idle_compaction_queue SET payload=?4 WHERE {UNSENT}"),
            params![chat_id, uuid, attempt, serde_json::to_string(rest)?],
        )?,
    };
    let at = mainframe_types::time::now_iso8601();
    let acknowledged = tx.execute(
        "UPDATE delegated_tasks SET delivery='acknowledged', updated_at=?3
         WHERE id=?1 AND parent_chat_id=?2 AND delivery='queued'",
        params![task_id, chat_id, at],
    )?;
    if taken == 0 || acknowledged == 0 {
        return Ok(None);
    }
    tx.commit()?;
    Ok(Some(at))
}

#[cfg(test)]
#[path = "idle_compaction_queue_results_tests.rs"]
mod tests;
