use crate::DbError;
use mainframe_types::chat::ChatMessage;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    pub fn task_result_title(&self) -> Option<&str> {
        self.message
            .metadata
            .as_ref()?
            .get("taskResultTitle")?
            .as_str()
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QueuedImage {
    pub media_type: String,
    pub data: String,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QueuedCommand {
    pub name: String,
    pub source: String,
    pub args: Option<String>,
}

pub fn pause_reason(db: &Connection, chat_id: &str) -> Result<Option<String>, DbError> {
    use rusqlite::OptionalExtension;
    Ok(db
        .query_row(
            "SELECT queue_pause_reason FROM chats WHERE id = ?1",
            [chat_id],
            |row| row.get(0),
        )
        .optional()?
        .flatten())
}

pub fn set_pause(db: &Connection, chat_id: &str, reason: Option<&str>) -> Result<(), DbError> {
    db.execute(
        "UPDATE chats SET queue_pause_reason = ?2 WHERE id = ?1",
        params![chat_id, reason],
    )?;
    Ok(())
}

pub fn contains_uuid(db: &Connection, uuid: &str) -> Result<bool, DbError> {
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM idle_compaction_queue WHERE uuid = ?1)",
        [uuid],
        |row| row.get(0),
    )?)
}

pub fn put(db: &Connection, chat_id: &str, input: &QueuedInput) -> Result<(), DbError> {
    let json = serde_json::to_string(input)?;
    let changed = db.execute(
        "INSERT INTO idle_compaction_queue(uuid,chat_id,payload) VALUES (?1,?2,?3)
        ON CONFLICT(uuid) DO UPDATE SET payload=excluded.payload WHERE chat_id=excluded.chat_id",
        params![input.uuid, chat_id, json],
    )?;
    if changed == 0 {
        return Err(DbError::Invariant(
            "Queued input UUID belongs to another chat".into(),
        ));
    }
    Ok(())
}

pub fn put_task_result(
    db: &Connection,
    chat_id: &str,
    input: &QueuedInput,
    task_ids: &[String],
) -> Result<bool, DbError> {
    let tx = db.unchecked_transaction()?;
    put(&tx, chat_id, input)?;
    let mut updated = 0;
    for task_id in task_ids {
        updated += tx.execute(
            "UPDATE delegated_tasks SET delivery='delivered', updated_at=?3
             WHERE id=?1 AND parent_chat_id=?2 AND delivery='owed'",
            params![task_id, chat_id, input.message.timestamp],
        )?;
    }
    if updated == 0 {
        return Ok(false);
    }
    tx.commit()?;
    Ok(true)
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

pub fn remove(db: &Connection, chat_id: &str, uuid: &str) -> Result<bool, DbError> {
    Ok(db.execute(
        "DELETE FROM idle_compaction_queue WHERE chat_id=?1 AND uuid=?2",
        params![chat_id, uuid],
    )? == 1)
}

#[cfg(test)]
#[path = "idle_compaction_queue_tests.rs"]
mod tests;
