use super::{DeliveryState, QueuedInput, put};
use crate::DbError;
use mainframe_types::orchestration::{QueuedTaskResult, TaskDelivery, TaskStatus};
use rusqlite::{Connection, OptionalExtension, params};

pub enum ResultAction {
    Dispatch(String),
    CheckRetry,
    Acknowledge(String),
}

pub struct ResultChange {
    pub stalled: Option<QueuedInput>,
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
    let check = matches!(action, ResultAction::CheckRetry);
    let Some(change) = apply(&tx, chat_id, read.clone(), action)? else {
        return Ok(None);
    };
    if check {
        return Ok(Some(change));
    }
    if let Some(stalled) = &change.stalled {
        put(&tx, chat_id, stalled)?;
    }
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
    let tasks = members(tx, chat_id, &row)?;
    let mut stalled = None;
    let mut acknowledged_at = None;
    let remaining = match action {
        ResultAction::Dispatch(_) if row.delivery != DeliveryState::Pending => return Ok(None),
        ResultAction::CheckRetry | ResultAction::Dispatch(_) => {
            match tasks.and_then(|tasks| split(&row, &tasks)) {
                Some((mut eligible, held)) => {
                    stalled = held;
                    if let (Some(input), ResultAction::Dispatch(attempt)) = (&mut eligible, action)
                    {
                        input.attempt = Some(attempt);
                        input.set_delivery(DeliveryState::Unconfirmed);
                    }
                    eligible
                }
                None if matches!(action, ResultAction::CheckRetry) => return Ok(None),
                None => {
                    row.set_delivery(DeliveryState::Rejected);
                    Some(row)
                }
            }
        }
        ResultAction::Acknowledge(id) => {
            let Some(tasks) = tasks else {
                return Ok(None);
            };
            if !tasks.iter().any(|m| m.result.task_id == id && m.eligible()) {
                return Ok(None);
            }
            let Some(rest) = subset(&row, &tasks, |m| {
                m.unresolved() || (m.eligible() && m.result.task_id != id)
            }) else {
                return Ok(None);
            };
            acknowledged_at = acknowledge(tx, chat_id, &id)?;
            if acknowledged_at.is_none() {
                return Ok(None);
            }
            rest
        }
    };
    Ok(Some(ResultChange {
        stalled,
        remaining,
        acknowledged_at,
    }))
}

type Partition = (Option<QueuedInput>, Option<QueuedInput>);

fn split(row: &QueuedInput, tasks: &[Member]) -> Option<Partition> {
    let eligible = subset(row, tasks, Member::eligible)?;
    let mut held = subset(row, tasks, Member::unresolved)?;
    if let Some(input) = &mut held {
        eligible.as_ref()?;
        input.attempt = None;
        input.uuid = nanoid::nanoid!();
        input.message.id.clone_from(&input.uuid);
        input
            .message
            .metadata
            .as_mut()?
            .insert("uuid".into(), serde_json::json!(input.uuid));
        input.set_delivery(DeliveryState::Rejected);
    }
    Some((eligible, held))
}

/// Outer None means a quoted boundary prevents a safe split.
fn subset(
    row: &QueuedInput,
    tasks: &[Member],
    keep: impl Fn(&Member) -> bool,
) -> Option<Option<QueuedInput>> {
    let kept: Vec<_> = tasks.iter().filter(|m| keep(m)).collect();
    if kept.is_empty() {
        return Some(None);
    }
    let mut rest = row.clone();
    rest.task_results = tasks.iter().map(|m| m.result.clone()).collect();
    if kept.len() == tasks.len() {
        return Some(Some(rest));
    }
    for task in tasks.iter().filter(|m| !keep(m)) {
        let id = &task.result.task_id;
        let body = QueuedTaskResult::remove(&rest.task_results, &rest.content, id)?;
        rest.task_results.retain(|r| &r.task_id != id);
        rest.edit_content(&body);
    }
    let title = kept
        .iter()
        .map(|m| m.title.as_deref().unwrap_or("Delegated task"))
        .collect::<Vec<_>>()
        .join(", ");
    rest.message
        .metadata
        .as_mut()?
        .insert("taskResultTitle".into(), serde_json::json!(title));
    Some(Some(rest))
}

struct Member {
    result: QueuedTaskResult,
    delivery: Option<TaskDelivery>,
    title: Option<String>,
}

impl Member {
    fn eligible(&self) -> bool {
        self.delivery == Some(TaskDelivery::Queued)
    }
    fn unresolved(&self) -> bool {
        matches!(
            self.delivery,
            None | Some(TaskDelivery::Pending | TaskDelivery::Owed)
        )
    }
}

fn member(db: &Connection, parent: &str, result: QueuedTaskResult) -> Result<Member, DbError> {
    let found = db
        .query_row(
            "SELECT status,delivery,title FROM delegated_tasks
         WHERE id=?1 AND parent_chat_id=?2 AND child_chat_id=?3",
            params![result.task_id, parent, result.child_chat_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                ))
            },
        )
        .optional()?;
    let delivery = found.as_ref().and_then(|(status, delivery, _)| {
        TaskStatus::parse(status)?.is_terminal().then_some(())?;
        TaskDelivery::parse(delivery)
    });
    Ok(Member {
        result,
        delivery,
        title: found.and_then(|r| r.2),
    })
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
        if !seen.insert(result.task_id.clone()) {
            return Ok(None);
        }
        members.push(member(db, parent, result)?);
    }
    Ok(Some(members))
}

pub(super) fn legacy(
    db: &Connection,
    parent: &str,
    body: &str,
) -> Result<Option<Vec<QueuedTaskResult>>, DbError> {
    QueuedTaskResult::legacy(body, |result| answer(db, parent, result))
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
    Ok(fields
        .map(|[error, summary]| QueuedTaskResult::answer(error.as_deref(), summary.as_deref())))
}

fn acknowledge(tx: &Connection, parent: &str, id: &str) -> Result<Option<String>, DbError> {
    let at = mainframe_types::time::now_iso8601();
    let changed = tx.execute(
        "UPDATE delegated_tasks SET delivery='acknowledged',updated_at=?3
         WHERE id=?1 AND parent_chat_id=?2 AND delivery='queued'",
        params![id, parent, at],
    )?;
    Ok((changed == 1).then_some(at))
}
