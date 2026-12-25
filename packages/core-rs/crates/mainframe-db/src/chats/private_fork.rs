//! A private fork's chat: the imported snapshot as a closed first segment on
//! a read-only native, then an open segment on the viewer's own provider, so
//! its first send hands the snapshot over like any provider switch.

use mainframe_types::chat::NewChat;
use mainframe_types::private_fork::{
    IMPORTED_HISTORY_ADAPTER_ID, ImportedRow, NewPrivateFork, PrivateForkOutcome,
};
use mainframe_types::segment::SegmentKind;
use mainframe_types::session_move::MovedFrom;
use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, params};

use super::{ChatsRepository, VendorStore};
use crate::DbError;
use crate::chat_native_sessions as natives;
use crate::chat_segments::insert_segment;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportedHistory {
    pub created_at: String,
    pub rows: Vec<ImportedRow>,
}

/// What `chat_imports.rows` holds: where a moved chat came from, first, then its rows.
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(untagged)]
enum Stored {
    Row(ImportedRow),
    Moved { moved: MovedFrom },
}

fn stored_rows(fork: &NewPrivateFork) -> Result<String, DbError> {
    let moved = fork.continuation.iter().map(|to| Stored::Moved {
        moved: to.from.clone(),
    });
    let rows = fork.rows.iter().cloned().map(Stored::Row);
    Ok(serde_json::to_string(
        &moved.chain(rows).collect::<Vec<_>>(),
    )?)
}

pub(crate) fn moved_from(db: &Connection, import_id: &str) -> Result<Option<MovedFrom>, DbError> {
    let stored: Option<Option<String>> = db
        .query_row(
            "SELECT json_extract(rows, '$[0].moved') FROM chat_imports WHERE id = ?",
            [import_id],
            |row| row.get(0),
        )
        .optional()?;
    let moved = stored.flatten().map(|raw| serde_json::from_str(&raw));
    Ok(moved.transpose()?)
}

impl ChatsRepository {
    /// Creates the fork once per project and request id; a repeat returns
    /// the chat the first request made.
    pub fn create_private_fork(
        &self,
        new_chat: &NewChat,
        fork: &NewPrivateFork,
    ) -> Result<PrivateForkOutcome, DbError> {
        let tx = self.db.unchecked_transaction()?;
        let existing: Option<String> = tx
            .query_row(
                "SELECT chat_id FROM chat_imports WHERE project_id = ? AND request_id = ?",
                [&new_chat.project_id, &fork.request_id],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(chat_id) = existing {
            let chat = self.get_inserted(&chat_id)?;
            return Ok(PrivateForkOutcome {
                chat,
                created: false,
            });
        }
        let id = self.insert_row(&tx, new_chat, VendorStore::Pending)?;
        let import_id = format!("imp_{}", nanoid::nanoid!());
        let now = now_iso8601();
        seed(&tx, &id, &import_id, new_chat, &now)?;
        tx.execute(
            "UPDATE chats SET title = ? WHERE id = ?",
            params![fork.title, id],
        )?;
        tx.execute(
            "INSERT INTO chat_imports (id, chat_id, project_id, request_id, rows, created_at) \
             VALUES (?, ?, ?, ?, ?, ?)",
            params![
                import_id,
                id,
                new_chat.project_id,
                fork.request_id,
                stored_rows(fork)?,
                now
            ],
        )?;
        if let Some(checkout) = &fork.continuation {
            crate::continuations::activate(&tx, &new_chat.project_id, &id, checkout)?;
            if let Some(state) = &checkout.state {
                self.keep_state(&tx, &id, &import_id, state)?;
            }
        }
        let chat = self.get_inserted(&id)?;
        tx.commit()?;
        Ok(PrivateForkOutcome {
            chat,
            created: true,
        })
    }

    pub fn imported_history(&self, import_id: &str) -> Result<Option<ImportedHistory>, DbError> {
        let stored = self
            .db
            .query_row(
                "SELECT rows, created_at FROM chat_imports WHERE id = ?",
                [import_id],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
            )
            .optional()?;
        stored
            .map(|(rows, created_at)| {
                let stored: Vec<Stored> = serde_json::from_str(&rows)?;
                let rows = stored.into_iter().filter_map(|stored| match stored {
                    Stored::Row(row) => Some(row),
                    Stored::Moved { .. } => None,
                });
                Ok(ImportedHistory {
                    created_at,
                    rows: rows.collect(),
                })
            })
            .transpose()
    }
}

fn seed(
    tx: &Connection,
    chat_id: &str,
    import_id: &str,
    new_chat: &NewChat,
    now: &str,
) -> Result<(), DbError> {
    let imported = format!("ns_{}", nanoid::nanoid!());
    natives::insert_fresh(tx, &imported, chat_id, IMPORTED_HISTORY_ADAPTER_ID, None)?;
    natives::set_native_id(tx, &imported, Some(import_id), None)?;
    let first = format!("seg_{}", nanoid::nanoid!());
    insert_segment(tx, chat_id, &first, SegmentKind::Initial, &imported, now)?;
    tx.execute(
        "UPDATE chat_segments SET closed_at = ? WHERE id = ?",
        params![now, first],
    )?;
    let own = format!("ns_{}", nanoid::nanoid!());
    let model = new_chat.model.as_deref().filter(|m| !m.is_empty());
    natives::insert_fresh(tx, &own, chat_id, &new_chat.adapter_id, model)?;
    let next = format!("seg_{}", nanoid::nanoid!());
    insert_segment(tx, chat_id, &next, SegmentKind::ProviderSwitch, &own, now)?;
    natives::write_mirror(tx, chat_id)
}
