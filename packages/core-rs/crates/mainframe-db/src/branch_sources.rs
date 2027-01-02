use crate::{DbError, session_moves};
use rusqlite::{Connection, OptionalExtension, params};

#[derive(Clone)]
pub struct Source {
    pub chat_id: String,
    pub source_id: String,
    /// The title Cloud was last sent. Empty until then.
    pub title: String,
    pub endpoint: String,
    pub ticket: String,
    /// The history the owner reviewed, in the server's own form.
    pub prefix: String,
    pub count: usize,
}

pub fn register(conn: &Connection, s: &Source) -> Result<(), DbError> {
    let tx = conn.unchecked_transaction()?;
    if session_moves::get(&tx, &s.chat_id)?.is_some() {
        return Err(DbError::Invalid("This session has moved.".into()));
    }
    if tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM branch_sources WHERE chat_id=?1 AND source_id<>?2 AND ended=0)",
        params![s.chat_id,s.source_id],
        |row| row.get::<_,bool>(0),
    )? {
        return Err(DbError::Invalid("This session is already shared. Reopen Share to change access.".into()));
    }
    let affected = tx.execute(
        "INSERT INTO branch_sources(source_id,chat_id,title,endpoint,ticket,prefix,row_count)
        VALUES (?1,?2,?3,?4,?5,?6,?7)
        ON CONFLICT(source_id) DO UPDATE SET ticket=excluded.ticket
        WHERE branch_sources.chat_id=excluded.chat_id AND branch_sources.endpoint=excluded.endpoint
        AND branch_sources.prefix=excluded.prefix AND branch_sources.row_count=excluded.row_count
        AND branch_sources.ended=0",
        params![
            s.source_id,
            s.chat_id,
            s.title,
            s.endpoint,
            s.ticket,
            s.prefix,
            s.count
        ],
    )?;
    if affected == 0 {
        return Err(DbError::Invalid(
            "This share belongs to another review.".into(),
        ));
    }
    tx.commit()?;
    Ok(())
}

pub fn list(conn: &Connection) -> Result<Vec<Source>, DbError> {
    select(conn, false)
}

/// Sources whose share must end, kept until Cloud confirms the end.
pub fn ending(conn: &Connection) -> Result<Vec<Source>, DbError> {
    select(conn, true)
}

/// Every share of `chat`, also one whose end Cloud has not confirmed.
pub fn of_chat(conn: &Connection, chat: &str) -> Result<Vec<Source>, DbError> {
    let mut all = list(conn)?;
    all.extend(ending(conn)?);
    all.retain(|source| source.chat_id == chat);
    Ok(all)
}

fn select(conn: &Connection, ended: bool) -> Result<Vec<Source>, DbError> {
    let mut statement = conn.prepare(
        "SELECT source_id,chat_id,title,endpoint,ticket,prefix,row_count FROM branch_sources
        WHERE ended=?1",
    )?;
    let rows = statement.query_map([ended], |r| {
        Ok(Source {
            source_id: r.get(0)?,
            chat_id: r.get(1)?,
            title: r.get(2)?,
            endpoint: r.get(3)?,
            ticket: r.get(4)?,
            prefix: r.get(5)?,
            count: r.get(6)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// A chat's share: the live one, or else one whose end Cloud has not confirmed.
pub struct ChatShare {
    pub source: Source,
    pub ended: bool,
    pub described: Option<String>,
}

pub fn shared_chat(conn: &Connection, chat: &str) -> Result<Option<ChatShare>, DbError> {
    let mut found = of_chat(conn, chat)?;
    if found.is_empty() {
        return Ok(None);
    }
    let source = found.swap_remove(0);
    let (ended, described) = conn.query_row(
        "SELECT ended,described FROM branch_sources WHERE source_id=?1",
        [&source.source_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    Ok(Some(ChatShare {
        source,
        ended,
        described,
    }))
}

pub fn describe(conn: &Connection, source: &Source, described: &str) -> Result<(), DbError> {
    conn.execute(
        "UPDATE branch_sources SET described=?3 WHERE source_id=?1 AND ticket=?2",
        params![source.source_id, source.ticket, described],
    )?;
    Ok(())
}

pub fn set_title(
    conn: &Connection,
    source: &str,
    ticket: &str,
    title: &str,
) -> Result<(), DbError> {
    conn.execute(
        "UPDATE branch_sources SET title=?3 WHERE source_id=?1 AND ticket=?2",
        params![source, ticket, title],
    )?;
    Ok(())
}

pub fn active(conn: &Connection, chat: &str) -> Result<bool, DbError> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM branch_sources WHERE chat_id=?1)",
        [chat],
        |r| r.get(0),
    )?)
}

pub fn remove(conn: &Connection, source: &str, ticket: &str) -> Result<(), DbError> {
    conn.execute(
        "DELETE FROM branch_sources WHERE source_id=?1 AND ticket=?2",
        params![source, ticket],
    )?;
    Ok(())
}

/// Marks the share as ended and returns why. A repeated call keeps the first reason.
pub fn end(
    conn: &Connection,
    source: &str,
    ticket: &str,
    reason: Option<&str>,
) -> Result<Option<String>, DbError> {
    let stored = conn
        .query_row(
            "UPDATE branch_sources SET ended=1,
             end_reason=CASE ended WHEN 0 THEN ?3 ELSE end_reason END
             WHERE source_id=?1 AND ticket=?2 RETURNING end_reason",
            params![source, ticket, reason],
            |row| row.get(0),
        )
        .optional()?;
    Ok(stored.flatten())
}
