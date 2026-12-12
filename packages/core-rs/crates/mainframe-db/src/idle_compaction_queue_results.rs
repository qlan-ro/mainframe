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
    let tasks = if input.task_results.is_empty() && input.task_result_title().is_some() {
        super::reconcile::legacy(db, chat_id, &input.content)?
            .unwrap_or_else(|| input.result_tasks())
    } else {
        input.task_results.clone()
    };
    for result in tasks {
        updated += db.execute(
            "UPDATE delegated_tasks SET delivery=?4, updated_at=?5
             WHERE id=?1 AND parent_chat_id=?2 AND delivery=?3 AND child_chat_id=?6",
            params![result.task_id, chat_id, from, to, now, result.child_chat_id],
        )?;
    }
    Ok(updated)
}

#[cfg(test)]
#[path = "idle_compaction_queue_results_tests.rs"]
mod tests;
