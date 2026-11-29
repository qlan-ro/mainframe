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

pub fn remove(db: &Connection, chat_id: &str, uuid: &str) -> Result<bool, DbError> {
    Ok(db.execute(
        "DELETE FROM idle_compaction_queue WHERE chat_id=?1 AND uuid=?2",
        params![chat_id, uuid],
    )? == 1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::DatabaseManager;
    use mainframe_types::chat::ChatMessageType;
    fn input(uuid: &str) -> QueuedInput {
        QueuedInput {
            delivery: DeliveryState::Pending,
            uuid: uuid.into(),
            content: "text".into(),
            prepared_text: "attachment\n\ntext".into(),
            text_prefix: "attachment".into(),
            images: vec![QueuedImage {
                media_type: "image/png".into(),
                data: "aW1hZ2U=".into(),
                path: Some("/tmp/image.png".into()),
            }],
            attachment_ids: Some(vec!["attachment-id".into()]),
            command: Some(QueuedCommand {
                name: "explain".into(),
                source: "mainframe".into(),
                args: Some("args".into()),
            }),
            message: ChatMessage {
                id: uuid.into(),
                chat_id: "c".into(),
                r#type: ChatMessageType::User,
                content: Vec::new(),
                timestamp: "timestamp".into(),
                metadata: None,
            },
            attempt: None,
        }
    }
    #[test]
    fn durable_fifo_keeps_payload_and_updates_without_reordering() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        let db = DatabaseManager::open(&path).unwrap();
        db.connection().execute("INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p','p','/p','','')",[]).unwrap();
        db.connection().execute("INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at) VALUES ('c','p','claude','active','','')",[]).unwrap();
        set_pause(db.connection(), "c", Some("Stopped")).unwrap();
        put(db.connection(), "c", &input("one")).unwrap();
        put(db.connection(), "c", &input("two")).unwrap();
        let mut unresolved = input("one");
        unresolved.set_delivery(DeliveryState::Unconfirmed);
        put(db.connection(), "c", &unresolved).unwrap();
        drop(db);
        let db = DatabaseManager::open(&path).unwrap();
        assert_eq!(
            list(db.connection(), "c").unwrap()[0].delivery,
            DeliveryState::Unconfirmed
        );
        let mut first = list(db.connection(), "c").unwrap().remove(0);
        first.content = "edited".into();
        first.set_delivery(DeliveryState::Rejected);
        put(db.connection(), "c", &first).unwrap();
        drop(db);
        let db = DatabaseManager::open(&path).unwrap();
        assert_eq!(
            list(db.connection(), "c").unwrap()[0].delivery,
            DeliveryState::Rejected
        );
        let items = list(db.connection(), "c").unwrap();
        assert_eq!(
            items.iter().map(|i| i.uuid.as_str()).collect::<Vec<_>>(),
            vec!["one", "two"]
        );
        assert_eq!(items[0].images[0].data, "aW1hZ2U=");
        assert_eq!(items[0].attachment_ids, Some(vec!["attachment-id".into()]));
        assert_eq!(
            items[0].command.as_ref().unwrap().args.as_deref(),
            Some("args")
        );
        assert_eq!(
            pause_reason(db.connection(), "c").unwrap().as_deref(),
            Some("Stopped")
        );
        set_pause(db.connection(), "c", None).unwrap();
        assert_eq!(pause_reason(db.connection(), "c").unwrap(), None);
        assert!(remove(db.connection(), "c", "one").unwrap());
        assert!(!remove(db.connection(), "c", "one").unwrap());
        assert_eq!(list(db.connection(), "c").unwrap()[0].uuid, "two");
    }

    #[test]
    fn an_attempt_update_applies_only_while_the_row_carries_that_attempt() {
        let db = DatabaseManager::open(std::path::Path::new(":memory:")).unwrap();
        db.connection().execute("INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p','p','/p','','')",[]).unwrap();
        db.connection().execute("INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at) VALUES ('c','p','claude','active','','')",[]).unwrap();
        let mut sent = input("one");
        sent.attempt = Some("a1".into());
        sent.set_delivery(DeliveryState::Unconfirmed);
        put(db.connection(), "c", &sent).unwrap();
        let mut back = sent.clone();
        back.set_delivery(DeliveryState::Pending);
        back.attempt = Some("a0".into());
        assert!(!put_back(db.connection(), "c", &back).unwrap());
        back.attempt = Some("a1".into());
        assert!(put_back(db.connection(), "c", &back).unwrap());
        // Pending now: the same attempt no longer matches.
        assert!(!put_back(db.connection(), "c", &back).unwrap());
        assert_eq!(
            list(db.connection(), "c").unwrap()[0].delivery,
            DeliveryState::Pending
        );
    }
}
