//! `credential_approvals` (migration 91): which chat, bot or session may use an
//! agent credential. Every use reads this table, so a removed grant is gone
//! with the next request.

use mainframe_types::credential::{
    CredentialAccess, CredentialGrant, GrantDuration, Grantee, GranteeKind,
};
use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::DbError;
use crate::delegated_tasks::is_task;
use crate::sql_types::{FromRow, SqlEnum, query_all, query_opt};

const SELECT: &str = "SELECT id, credential_id, project_id, bot_id, access, duration, chat_id, \
     created_at FROM credential_approvals";

/// Nobody remembers an unused one-time grant for long, so it stops counting.
const LIVE: &str = "(duration <> 'once' OR julianday(created_at) > julianday('now', '-1 hour'))";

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

pub struct NewGrant<'a> {
    pub credential_id: &'a str,
    pub grantee: &'a Grantee,
    pub access: CredentialAccess,
    pub duration: GrantDuration,
    pub chat_id: Option<&'a str>,
}

struct GrantRow(CredentialGrant);

impl FromRow for GrantRow {
    type Error = DbError;

    fn from_row(row: &Row<'_>) -> Result<Self, DbError> {
        let project: Option<String> = row.get(2)?;
        let bot: Option<String> = row.get(3)?;
        let (kind, id) = match (project, bot) {
            (None, None) => (GranteeKind::EverySession, row.get(1)?),
            (Some(id), None) => (GranteeKind::Project, id),
            (None, Some(id)) => (GranteeKind::Bot, id),
            _ => return Err(DbError::Invariant("A grant names one grantee.".into())),
        };
        Ok(Self(CredentialGrant {
            id: row.get(0)?,
            credential_id: row.get(1)?,
            grantee: Grantee { kind, id },
            access: row.get::<_, SqlEnum<_>>(4)?.0,
            duration: row.get::<_, SqlEnum<_>>(5)?.0,
            chat_id: row.get(6)?,
            created_at: row.get(7)?,
        }))
    }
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
    chat.bot_removed = chat.bot_id.is_none() && worked_for_removed_bot(db, chat_id)?;
    Ok(Some(chat))
}

/// Whether the chat is or was a removed bot's conversation or consult, or was
/// started from one: a task at any time, a session of its own only after the
/// removal.
fn worked_for_removed_bot(db: &Connection, chat_id: &str) -> Result<bool, DbError> {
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
         SELECT EXISTS (
             SELECT 1 FROM origin o JOIN project_bots b ON b.removed_at <= o.since AND (
                 b.chat_id = o.chat_id
                 OR b.id IN (SELECT bot_id FROM project_bot_past_chats WHERE chat_id = o.chat_id)
                 OR b.id IN (SELECT bot_id FROM project_bot_consults WHERE chat_id = o.chat_id)
                 OR b.id = (SELECT ",
        handed_to!(),
        " FROM assistant_handoffs h
                     WHERE h.chat_id = o.chat_id ORDER BY h.created_at LIMIT 1)))"
    );
    Ok(db.query_row(sql, [chat_id], |row| row.get(0))?)
}

/// How a person recognizes a grantee. Bots of different projects may share a
/// name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GranteeDetails {
    pub name: String,
    pub project_id: String,
    pub project_name: String,
}

/// A grantee that can still receive a grant.
pub fn grantee_details(
    db: &Connection,
    grantee: &Grantee,
) -> Result<Option<GranteeDetails>, DbError> {
    let sql = match grantee.kind {
        GranteeKind::EverySession => return Ok(None),
        GranteeKind::Project => "SELECT name, id, name FROM projects WHERE id = ?",
        GranteeKind::Bot => {
            "SELECT b.name, p.id, p.name FROM project_bots b JOIN projects p ON p.id = b.project_id
             WHERE b.id = ? AND b.removed_at IS NULL"
        }
    };
    Ok(db
        .query_row(sql, [&grantee.id], |row| {
            Ok(GranteeDetails {
                name: row.get(0)?,
                project_id: row.get(1)?,
                project_name: row.get(2)?,
            })
        })
        .optional()?)
}

/// Stores the grant in place of one with the same grantee, duration, chat and target.
pub fn insert(db: &Connection, new: &NewGrant<'_>) -> Result<CredentialGrant, DbError> {
    insert_for(db, new, nanoid::nanoid!(), None)
}

pub fn insert_for(
    db: &Connection,
    new: &NewGrant<'_>,
    id: String,
    target: Option<&str>,
) -> Result<CredentialGrant, DbError> {
    let (project, bot) = match new.grantee.kind {
        GranteeKind::EverySession => (None, None),
        GranteeKind::Project => (Some(&new.grantee.id), None),
        GranteeKind::Bot => (None, Some(&new.grantee.id)),
    };
    let tx = db.unchecked_transaction()?;
    tx.execute(
        &format!(
            "DELETE FROM credential_approvals WHERE NOT {LIVE} OR (credential_id = ?1
             AND project_id IS ?2 AND bot_id IS ?3 AND duration = ?4 AND chat_id IS ?5
             AND target IS ?6)"
        ),
        params![
            new.credential_id,
            project,
            bot,
            SqlEnum(new.duration),
            new.chat_id,
            target
        ],
    )?;
    tx.execute(
        "INSERT INTO credential_approvals
             (id, credential_id, project_id, bot_id, access, duration, chat_id, created_at, target)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            id,
            new.credential_id,
            project,
            bot,
            SqlEnum(new.access),
            SqlEnum(new.duration),
            new.chat_id,
            now_iso8601(),
            target
        ],
    )?;
    tx.commit()?;
    query_opt::<GrantRow>(db, &format!("{SELECT} WHERE id = ?"), [&id])?
        .map(|row| row.0)
        .ok_or_else(|| DbError::NotFound {
            entity: "Grant",
            id,
        })
}

pub fn list(db: &Connection, credential_id: &str) -> Result<Vec<CredentialGrant>, DbError> {
    let sql = format!("{SELECT} WHERE credential_id = ? AND {LIVE} ORDER BY created_at, rowid");
    let rows = query_all::<GrantRow>(db, &sql, [credential_id])?;
    Ok(rows.into_iter().map(|row| row.0).collect())
}

/// Access available without a particular method and address.
pub fn usable_by(
    db: &Connection,
    credential_id: &str,
    chat: &ChatIdentity,
) -> Result<Vec<CredentialGrant>, DbError> {
    usable_for(db, credential_id, chat, None)
}

pub fn usable_for(
    db: &Connection,
    credential_id: &str,
    chat: &ChatIdentity,
    target: Option<&str>,
) -> Result<Vec<CredentialGrant>, DbError> {
    if chat.bot_removed {
        return Ok(Vec::new());
    }
    let sql = format!(
        "{SELECT} WHERE credential_id = ?1 AND ((project_id IS NULL AND bot_id IS NULL) OR (project_id = ?2 AND ?3 IS NULL) OR bot_id = ?3) \
         AND (chat_id IS NULL OR chat_id = ?4) AND (target IS NULL OR target = ?5) AND {LIVE} ORDER BY duration = 'once', created_at"
    );
    let params = params![
        credential_id,
        chat.project_id,
        chat.bot_id,
        chat.chat_id,
        target
    ];
    let rows = query_all::<GrantRow>(db, &sql, params)?;
    Ok(rows.into_iter().map(|row| row.0).collect())
}

pub fn delete(db: &Connection, credential_id: &str, id: &str) -> Result<bool, DbError> {
    let removed = db.execute(
        "DELETE FROM credential_approvals WHERE credential_id = ? AND id = ?",
        [credential_id, id],
    )?;
    Ok(removed == 1)
}
