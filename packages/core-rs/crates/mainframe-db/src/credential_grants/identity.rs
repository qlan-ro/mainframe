//! Which bot a chat belongs to, and whether that bot was removed.

use rusqlite::{Connection, OptionalExtension};

use crate::DbError;
use crate::delegated_tasks::is_task;

/// Who a chat is, as stored. A delegated child and a chat of a removed bot
/// have no bot, so neither can use a grant made to one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatIdentity {
    pub chat_id: String,
    pub project_id: String,
    pub bot_id: Option<String>,
    /// Another chat delegated a task to this one.
    pub delegated: bool,
    /// It did the work of a bot that was removed, so no grant reaches it.
    pub bot_removed: bool,
}

/// The coordinator handoff `h` went to: the one in place when it was made.
macro_rules! handed_to {
    () => {
        "(SELECT x.id FROM project_bots x
          WHERE x.project_id = h.project_id AND x.coordinator = 1
            AND (x.removed_at IS NULL OR x.removed_at > h.created_at)
          ORDER BY x.removed_at IS NULL, x.removed_at LIMIT 1)"
    };
}

/// The chat's project and the bot it belongs to: its direct conversation, one
/// of its consults, or a chat an older version started for a handoff from Home.
pub fn chat_identity(db: &Connection, chat_id: &str) -> Result<Option<ChatIdentity>, DbError> {
    let found = db
        .query_row(
            concat!("SELECT c.id, c.project_id,
                 CASE WHEN EXISTS (SELECT 1 FROM delegated_tasks WHERE child_chat_id = c.id AND role <> 'session')
                 THEN NULL ELSE (
                     SELECT b.id FROM project_bots b
                     WHERE b.project_id = c.project_id AND b.removed_at IS NULL AND (
                         b.chat_id = c.id
                         OR b.id IN (SELECT bot_id FROM project_bot_consults WHERE chat_id = c.id)
                         OR b.id = (SELECT ", handed_to!(), " FROM assistant_handoffs h
                             WHERE h.chat_id = c.id ORDER BY h.created_at LIMIT 1))
                     ORDER BY b.chat_id IS c.id DESC LIMIT 1) END,
                 EXISTS (SELECT 1 FROM delegated_tasks WHERE child_chat_id = c.id AND role <> 'session')
             FROM chats c WHERE c.id = ? AND c.deleted_at IS NULL"),
            [chat_id],
            |row| {
                Ok(ChatIdentity {
                    chat_id: row.get(0)?,
                    project_id: row.get(1)?,
                    bot_id: row.get(2)?,
                    delegated: row.get(3)?,
                    bot_removed: false,
                })
            },
        )
        .optional()?;
    let Some(mut chat) = found else {
        return Ok(None);
    };
    chat.bot_removed = chat.bot_id.is_none() && cut_off_at(db, chat_id)?.is_some();
    Ok(Some(chat))
}

/// When the bot was removed whose conversation or consult the chat is or was,
/// or from which it was started: a task at any time, a session of its own only
/// after the removal.
fn cut_off_at(db: &Connection, chat_id: &str) -> Result<Option<String>, DbError> {
    let sql = concat!(
        "WITH RECURSIVE origin(chat_id, since) AS (
             SELECT ?1, '9999'
             UNION
             SELECT t.parent_chat_id, o.since
             FROM delegated_tasks t JOIN origin o ON t.child_chat_id = o.chat_id
             WHERE t.",
        is_task!(),
        "    UNION
             SELECT c.created_by_chat_id,
                 CASE WHEN c.parent_chat_id = c.created_by_chat_id THEN o.since
                 ELSE min(o.since, c.created_at) END
             FROM chats c JOIN origin o ON c.id = o.chat_id
             WHERE c.created_by_chat_id IS NOT NULL)
         SELECT min(removed_at) FROM (
             SELECT b.removed_at FROM origin o JOIN project_bots b ON b.removed_at <= o.since AND (
                 b.chat_id = o.chat_id
                 OR b.id IN (SELECT bot_id FROM project_bot_past_chats WHERE chat_id = o.chat_id)
                 OR b.id IN (SELECT bot_id FROM project_bot_consults WHERE chat_id = o.chat_id)
                 OR b.id = (SELECT ",
        handed_to!(),
        " FROM assistant_handoffs h
                     WHERE h.chat_id = o.chat_id ORDER BY h.created_at LIMIT 1))
             UNION ALL
             SELECT r.removed_at FROM origin o JOIN removed_bot_chats r
             ON r.chat_id = o.chat_id AND r.removed_at <= o.since)"
    );
    Ok(db.query_row(sql, [chat_id], |row| row.get(0))?)
}

/// Before the chats whose `column` is `value` are deleted: notes which chats
/// that stay are cut off, since what shows it goes with the deleted ones.
pub(crate) fn keep_cut_off(db: &Connection, column: &str, value: &str) -> Result<(), DbError> {
    let mut below = db.prepare(&format!(
        "WITH RECURSIVE below(id) AS (
             SELECT id FROM chats WHERE {column} = ?1
             UNION SELECT c.id FROM chats c JOIN below b ON c.created_by_chat_id = b.id)
         SELECT id FROM below WHERE id NOT IN (SELECT id FROM chats WHERE {column} = ?1)"
    ))?;
    let below = below.query_map([value], |row| row.get::<_, String>(0))?;
    for chat in below.collect::<Result<Vec<_>, _>>()? {
        if let Some(at) = cut_off_at(db, &chat)? {
            db.execute(
                "INSERT OR IGNORE INTO removed_bot_chats (chat_id, removed_at) VALUES (?, ?)",
                [&chat, &at],
            )?;
        }
    }
    Ok(())
}
