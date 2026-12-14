use crate::DbError;
use mainframe_types::chat::{ChatMessage, MessageContent};
use mainframe_types::content::LeafContent;
use mainframe_types::orchestration::QueuedTaskResult;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QueuedInput {
    #[serde(default)]
    pub delivery: DeliveryState,
    pub uuid: String,
    pub content: String,
    pub prepared_text: String,
    pub text_prefix: String,
    pub images: Vec<QueuedImage>,
    pub attachment_ids: Option<Vec<String>>,
    pub command: Option<QueuedCommand>,
    pub message: ChatMessage,
    /// The dispatch attempt that last marked the row Unconfirmed. A late
    /// update from that attempt applies only while the row still carries it
    /// ([`put_back`]).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attempt: Option<String>,
    /// Task results whose tasks stay `queued` until the row leaves; empty on older rows.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub task_results: Vec<QueuedTaskResult>,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeliveryState {
    #[default]
    Pending,
    #[serde(alias = "resend_scheduled")]
    Unconfirmed,
    Rejected,
}
impl DeliveryState {
    pub fn ready_to_dispatch(self) -> bool {
        self == Self::Pending
    }

    pub fn recovery_label(self) -> Option<String> {
        match self {
            Self::Pending => None,
            Self::Unconfirmed => Some("unconfirmed".into()),
            Self::Rejected => Some("rejected".into()),
        }
    }
}
impl QueuedInput {
    /// A rewrite replaces everything the user typed. A resource link has no
    /// text to rewrite, so it goes with the text around it.
    pub fn edit_content(&mut self, content: &str) {
        let blocks = &mut self.message.content;
        if blocks.iter().any(is_resource_link) {
            blocks.retain(|block| !is_typed(block));
        } else if !self.content.is_empty()
            && let Some(MessageContent::Leaf(LeafContent::Text { text, .. })) = blocks.last()
            && text == &self.content
        {
            blocks.pop();
        }
        if !content.is_empty() {
            self.message
                .content
                .push(MessageContent::Leaf(LeafContent::Text {
                    text: content.to_owned(),
                    parent_tool_use_id: None,
                }));
        }
        self.prepared_text = match (self.text_prefix.is_empty(), content.is_empty()) {
            (true, _) => content.to_owned(),
            (false, true) => self.text_prefix.clone(),
            (false, false) => format!("{}\n\n{content}", self.text_prefix),
        };
        self.content = content.to_owned();
    }

    pub fn task_result_title(&self) -> Option<&str> {
        self.message
            .metadata
            .as_ref()?
            .get("taskResultTitle")?
            .as_str()
    }

    /// The uuid of a task result, `None` for any other input.
    pub fn task_result_uuid(&self) -> Option<&str> {
        self.task_result_title().map(|_| self.uuid.as_str())
    }

    /// The tasks a task result carries; an older row, only the one its text opens with.
    pub fn result_tasks(&self) -> Vec<QueuedTaskResult> {
        if !self.task_results.is_empty() || self.task_result_title().is_none() {
            return self.task_results.clone();
        }
        QueuedTaskResult::leading(&self.content)
            .into_iter()
            .collect()
    }

    pub fn participates_in_dispatch(&self) -> bool {
        self.task_result_title().is_none() || self.delivery.ready_to_dispatch()
    }

    pub fn matches_provider_uuid(&self, uuid: &str) -> bool {
        self.uuid == uuid
    }

    pub fn matches_provider_message(&self, message: &ChatMessage) -> bool {
        self.matches_provider_uuid(&message.id)
            || message
                .metadata
                .as_ref()
                .and_then(|metadata| metadata.get("providerInputUuid"))
                .and_then(serde_json::Value::as_str)
                .is_some_and(|uuid| self.matches_provider_uuid(uuid))
    }

    pub fn queued_ref(&self, chat_id: &str) -> mainframe_types::chat::QueuedMessageRef {
        mainframe_types::chat::QueuedMessageRef {
            attempt: self.attempt.clone(),
            delivery: self.delivery.recovery_label(),
            pause_reason: None,
            held_by_work: None,
            message_id: self.message.id.clone(),
            chat_id: chat_id.to_owned(),
            uuid: self.uuid.clone(),
            content: self.content.clone(),
            attachment_ids: self.attachment_ids.clone(),
            timestamp: self.message.timestamp.clone(),
            steered: None,
        }
    }

    pub fn set_delivery(&mut self, state: DeliveryState) {
        self.delivery = state;
        let metadata = self.message.metadata.get_or_insert_default();
        metadata.insert("queueDelivery".into(), serde_json::json!(state));
    }
}

fn is_resource_link(block: &MessageContent) -> bool {
    matches!(
        block,
        MessageContent::Leaf(LeafContent::ResourceLink { .. })
    )
}

fn is_typed(block: &MessageContent) -> bool {
    is_resource_link(block) || matches!(block, MessageContent::Leaf(LeafContent::Text { .. }))
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QueuedImage {
    pub media_type: String,
    pub data: String,
    pub path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QueuedCommand {
    pub name: String,
    pub source: String,
    pub args: Option<String>,
}

/// A chat's persisted queue pause.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueuePause {
    pub reason: String,
    /// The user sent a turn past it, so task results pass it.
    pub admits_results: bool,
}

pub fn pause(db: &Connection, chat_id: &str) -> Result<Option<QueuePause>, DbError> {
    use rusqlite::OptionalExtension;
    let row: Option<(Option<String>, bool)> = db
        .query_row(
            "SELECT queue_pause_reason, queue_pause_admits_results FROM chats WHERE id = ?1",
            [chat_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    Ok(row.and_then(|(reason, admits_results)| {
        Some(QueuePause {
            reason: reason?,
            admits_results,
        })
    }))
}

/// A new pause, or none; either way it holds task results again.
pub fn set_pause(db: &Connection, chat_id: &str, reason: Option<&str>) -> Result<(), DbError> {
    db.execute(
        "UPDATE chats SET queue_pause_reason = ?2, queue_pause_admits_results = 0 WHERE id = ?1",
        params![chat_id, reason],
    )?;
    Ok(())
}

/// Lets task results past the chat's current pause.
pub fn admit_results(db: &Connection, chat_id: &str) -> Result<(), DbError> {
    db.execute(
        "UPDATE chats SET queue_pause_admits_results = 1
         WHERE id = ?1 AND queue_pause_reason IS NOT NULL",
        [chat_id],
    )?;
    Ok(())
}

pub fn put(db: &Connection, chat_id: &str, input: &QueuedInput) -> Result<(), DbError> {
    let json = serde_json::to_string(input)?;
    db.execute(
        "INSERT INTO idle_compaction_queue(uuid,chat_id,payload) VALUES (?1,?2,?3)
        ON CONFLICT(uuid) DO UPDATE SET payload=excluded.payload WHERE chat_id=excluded.chat_id",
        params![input.uuid, chat_id, json],
    )?;
    Ok(())
}

pub fn replace(
    db: &Connection,
    chat_id: &str,
    previous: &str,
    input: &QueuedInput,
) -> Result<bool, DbError> {
    Ok(db.execute(
        "UPDATE idle_compaction_queue SET uuid=?3,payload=?4 WHERE chat_id=?1 AND uuid=?2",
        params![chat_id, previous, input.uuid, serde_json::to_string(input)?],
    )? == 1)
}

/// Puts `input` back only while its row is still Unconfirmed by the dispatch
/// attempt `input` carries: an edit, a retry or a settled delivery since then
/// wins. `false` when the row moved on, is gone, or `input` has no attempt.
pub fn put_back(db: &Connection, chat_id: &str, input: &QueuedInput) -> Result<bool, DbError> {
    let Some(attempt) = input.attempt.as_deref() else {
        return Ok(false);
    };
    Ok(db.execute(
        "UPDATE idle_compaction_queue SET payload=?4 WHERE chat_id=?1 AND uuid=?2
        AND json_extract(payload,'$.attempt')=?3
        AND json_extract(payload,'$.delivery')='unconfirmed'",
        params![chat_id, input.uuid, attempt, serde_json::to_string(input)?],
    )? == 1)
}

pub fn list(db: &Connection, chat_id: &str) -> Result<Vec<QueuedInput>, DbError> {
    let mut stmt =
        db.prepare("SELECT payload FROM idle_compaction_queue WHERE chat_id=?1 ORDER BY rowid")?;
    let rows = stmt.query_map([chat_id], |r| r.get::<_, String>(0))?;
    rows.map(|r| Ok(serde_json::from_str(&r?)?)).collect()
}

pub fn chat_ids(db: &Connection) -> Result<std::collections::HashSet<String>, DbError> {
    let mut stmt = db.prepare_cached("SELECT DISTINCT chat_id FROM idle_compaction_queue")?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Removes a row its provider took: its queued tasks are delivered.
pub fn remove(db: &Connection, chat_id: &str, uuid: &str) -> Result<bool, DbError> {
    take(db, chat_id, uuid, "delivered")
}

/// Removes a row that never went out: its queued tasks are dropped.
pub fn discard(db: &Connection, chat_id: &str, uuid: &str) -> Result<bool, DbError> {
    take(db, chat_id, uuid, "dropped")
}

fn take(db: &Connection, chat_id: &str, uuid: &str, delivery: &str) -> Result<bool, DbError> {
    use rusqlite::OptionalExtension;
    let tx = db.unchecked_transaction()?;
    let payload: Option<String> = tx
        .query_row(
            "DELETE FROM idle_compaction_queue WHERE chat_id=?1 AND uuid=?2 RETURNING payload",
            params![chat_id, uuid],
            |row| row.get(0),
        )
        .optional()?;
    let Some(payload) = payload else {
        return Ok(false);
    };
    let input: QueuedInput = serde_json::from_str(&payload)?;
    results::settle(&tx, chat_id, &input, "queued", delivery)?;
    tx.commit()?;
    Ok(true)
}

#[path = "idle_compaction_queue_results.rs"]
mod results;
pub use results::put_task_result;
#[path = "idle_compaction_queue_reconcile.rs"]
mod reconcile;
pub use reconcile::{ResultAction, ResultChange, reconcile_result};

#[cfg(test)]
#[path = "idle_compaction_queue_tests.rs"]
mod tests;
