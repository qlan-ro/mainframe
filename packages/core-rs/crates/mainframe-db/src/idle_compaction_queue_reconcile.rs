use super::{DeliveryState, QueuedInput, put};
use crate::DbError;
use mainframe_types::orchestration::{QueuedTaskResult, TaskDelivery, TaskStatus};
use rusqlite::{Connection, OptionalExtension, params};

pub enum ResultAction {
    Dispatch(String),
    Acknowledge(String),
}

pub struct ResultChange {
    pub remaining: Option<QueuedInput>,
    pub acknowledged_at: Option<String>,
}

/// Claim the current unsent row or withdraw a read result under the same SQLite transaction.
pub fn reconcile_result(
    db: &Connection,
    chat_id: &str,
    read: &QueuedInput,
    action: ResultAction,
) -> Result<Option<ResultChange>, DbError> {
    let tx = db.unchecked_transaction()?;
    if !matches_row(&tx, chat_id, read)? {
        return Ok(None);
    }
    let Some(change) = apply(&tx, chat_id, read.clone(), action)? else {
        return Ok(None);
    };
    if let Some(input) = &change.remaining {
        put(&tx, chat_id, input)?;
    } else {
        tx.execute(
            "DELETE FROM idle_compaction_queue WHERE chat_id=?1 AND uuid=?2",
            params![chat_id, read.uuid],
        )?;
    }
    tx.commit()?;
    Ok(Some(change))
}

fn matches_row(tx: &Connection, chat_id: &str, read: &QueuedInput) -> Result<bool, DbError> {
    if read.delivery == DeliveryState::Unconfirmed || read.task_result_title().is_none() {
        return Ok(false);
    }
    let payload: Option<String> = tx
        .query_row(
            "SELECT payload FROM idle_compaction_queue WHERE chat_id=?1 AND uuid=?2",
            params![chat_id, read.uuid],
            |row| row.get(0),
        )
        .optional()?;
    let Some(payload) = payload else {
        return Ok(false);
    };
    Ok(serde_json::from_str::<QueuedInput>(&payload)? == *read)
}

fn apply(
    tx: &Connection,
    chat_id: &str,
    mut row: QueuedInput,
    action: ResultAction,
) -> Result<Option<ResultChange>, DbError> {
    let members = members(tx, chat_id, &row)?;
    let mut acknowledged_at = None;
    let remaining = match action {
        ResultAction::Dispatch(attempt) if row.delivery == DeliveryState::Pending => {
            match members.and_then(|tasks| filter(&row, tasks, None)) {
                Some(Some(mut eligible)) => {
                    eligible.attempt = Some(attempt);
                    eligible.set_delivery(DeliveryState::Unconfirmed);
                    Some(eligible)
                }
                Some(None) => None,
                None => {
                    row.set_delivery(DeliveryState::Rejected);
                    Some(row)
                }
            }
        }
        ResultAction::Dispatch(_) => return Ok(None),
        ResultAction::Acknowledge(id) => {
            let Some(rest) = members.and_then(|tasks| filter(&row, tasks, Some(&id))) else {
                return Ok(None);
            };
            let at = mainframe_types::time::now_iso8601();
            if tx.execute(
                "UPDATE delegated_tasks SET delivery='acknowledged',updated_at=?3
                 WHERE id=?1 AND parent_chat_id=?2 AND delivery='queued'",
                params![id, chat_id, at],
            )? != 1
            {
                return Ok(None);
            }
            acknowledged_at = Some(at);
            rest
        }
    };
    Ok(Some(ResultChange {
        remaining,
        acknowledged_at,
    }))
}

/// None if the row cannot be split safely, Some(None) when nothing remains.
fn filter(
    row: &QueuedInput,
    tasks: Vec<Member>,
    read: Option<&str>,
) -> Option<Option<QueuedInput>> {
    if let Some(id) = read
        && !tasks
            .iter()
            .any(|m| m.result.task_id == id && m.delivery == TaskDelivery::Queued)
    {
        return None;
    }
    let mut rest = row.clone();
    rest.task_results = tasks.iter().map(|m| m.result.clone()).collect();
    for task in tasks {
        let id = task.result.task_id;
        match task.delivery {
            TaskDelivery::Queued if Some(id.as_str()) != read => continue,
            TaskDelivery::Pending | TaskDelivery::Owed => return None,
            _ => {}
        }
        if rest.task_results.len() == 1 {
            return Some(None);
        }
        let body = QueuedTaskResult::remove(&rest.task_results, &rest.content, &id)?;
        rest.task_results.retain(|r| r.task_id != id);
        rest.edit_content(&body);
    }
    Some(Some(rest))
}

struct Member {
    result: QueuedTaskResult,
    delivery: TaskDelivery,
}

fn member(
    db: &Connection,
    parent: &str,
    result: &QueuedTaskResult,
) -> Result<Option<TaskDelivery>, DbError> {
    let found = db
        .query_row(
            "SELECT status,delivery FROM delegated_tasks
             WHERE id=?1 AND parent_chat_id=?2 AND child_chat_id=?3",
            params![result.task_id, parent, result.child_chat_id],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?;
    Ok(found.and_then(|(status, delivery)| {
        TaskStatus::parse(&status)?.is_terminal().then_some(())?;
        TaskDelivery::parse(&delivery)
    }))
}

fn members(
    db: &Connection,
    parent: &str,
    row: &QueuedInput,
) -> Result<Option<Vec<Member>>, DbError> {
    if row.message.chat_id != parent
        || row.command.is_some()
        || !row.images.is_empty()
        || row.attachment_ids.is_some()
        || row.prepared_text != row.content
    {
        return Ok(None);
    }
    let results = if row.task_results.is_empty() {
        let Some(results) = legacy(db, parent, &row.content)? else {
            return Ok(None);
        };
        results
    } else {
        if let Some(first) = QueuedTaskResult::leading(&row.content)
            && row.task_results.first() != Some(&first)
        {
            return Ok(None);
        }
        row.task_results.clone()
    };
    let mut seen = std::collections::HashSet::new();
    let mut members = Vec::new();
    for result in results {
        let Some(delivery) = member(db, parent, &result)? else {
            return Ok(None);
        };
        if !seen.insert(result.task_id.clone()) {
            return Ok(None);
        }
        members.push(Member { result, delivery });
    }
    Ok(Some(members))
}

pub(super) fn legacy(
    db: &Connection,
    parent: &str,
    mut body: &str,
) -> Result<Option<Vec<QueuedTaskResult>>, DbError> {
    const CLOSE: &str = "\n</mainframe-task-result>";
    const BOUNDARY: &str = "\n</mainframe-task-result>\n\n";
    let mut results = Vec::new();
    loop {
        let Some((header, text)) = body.split_once('\n') else {
            return Ok(None);
        };
        let Some(result) = QueuedTaskResult::leading(header) else {
            return Ok(None);
        };
        if !header.ends_with('>')
            || mainframe_types::task_result::task_results(&format!("{header}{CLOSE}")).len() != 1
        {
            return Ok(None);
        }
        let Some(answer_text) = text.strip_suffix(CLOSE) else {
            return Ok(None);
        };
        if !answer_text.contains(CLOSE) {
            results.push(result);
            return Ok(Some(results));
        }
        // A quoted boundary is indistinguishable from a sibling until the stored answer ends.
        let Some(answer) = answer(db, parent, &result)? else {
            return Ok(None);
        };
        let Some(tail) = text.strip_prefix(&answer) else {
            return Ok(None);
        };
        results.push(result);
        if tail == CLOSE {
            return Ok(Some(results));
        }
        let Some(next) = tail.strip_prefix(BOUNDARY) else {
            return Ok(None);
        };
        body = next;
    }
}

fn answer(
    db: &Connection,
    parent: &str,
    result: &QueuedTaskResult,
) -> Result<Option<String>, DbError> {
    let fields = db
        .query_row(
            "SELECT error,summary FROM delegated_tasks
             WHERE id=?1 AND parent_chat_id=?2 AND child_chat_id=?3",
            params![result.task_id, parent, result.child_chat_id],
            |r| Ok([r.get::<_, Option<String>>(0)?, r.get(1)?]),
        )
        .optional()?;
    Ok(fields.map(|fields| {
        fields
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n\n")
    }))
}
