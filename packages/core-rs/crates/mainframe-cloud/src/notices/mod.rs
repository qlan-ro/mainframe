//! What teammates did for one person: shared, offered, finished, commented or reviewed. Who, what kind, where and when.
//! Never a title or content.
use rusqlite::{Transaction, params};
use serde::Serialize;

use crate::ApiError;
use crate::access::{Access, is_live_membership};
use crate::store::now;

const KEEP_DAYS: i64 = 30;
const PAGE: usize = 100;

#[derive(Clone, Copy)]
pub(crate) enum Kind {
    Session,
    Artifact,
    Chat,
    /// A task was finished.
    Done,
    /// A task got a comment.
    Comment,
    /// A review was completed.
    Review,
}

impl Kind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Session => "session",
            Self::Artifact => "artifact",
            Self::Chat => "chat",
            Self::Done => "done",
            Self::Comment => "comment",
            Self::Review => "review",
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Sender {
    membership_id: String,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Notice {
    id: i64,
    kind: String,
    project_id: String,
    item_id: String,
    from: Sender,
    created_at: String,
}

pub(crate) struct News {
    pub notices: Vec<Notice>,
    /// Where the next read continues.
    pub cursor: i64,
}

fn add(
    tx: &Transaction<'_>,
    access: &Access,
    kind: Kind,
    item: &str,
    recipients: &[String],
) -> Result<(), ApiError> {
    let oldest = chrono::Utc::now() - chrono::Duration::days(KEEP_DAYS);
    tx.execute(
        "DELETE FROM notices WHERE created_at < ?1",
        [oldest.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)],
    )?;
    let mut count = tx.prepare_cached(
        "UPDATE users SET notices_seq = notices_seq + 1
         WHERE id = (SELECT user_id FROM memberships WHERE id = ?1) RETURNING id, notices_seq",
    )?;
    let mut insert = tx.prepare_cached(
        "INSERT INTO notices
         (user_id, seq, project_id, recipient_id, actor_id, kind, item_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
    )?;
    // One notice per item, so taking someone out and adding them again can't fill the disk.
    let mut replace = tx.prepare_cached(
        "DELETE FROM notices WHERE user_id = (SELECT user_id FROM memberships WHERE id = ?1)
         AND recipient_id = ?1 AND kind = ?2 AND item_id = ?3",
    )?;
    let (project, actor, created) = (&access.project.id, access.membership_id(), now());
    for recipient in recipients {
        replace.execute([recipient, kind.as_str(), item])?;
        let (user, seq): (String, i64) =
            count.query_row([recipient], |row| Ok((row.get(0)?, row.get(1)?)))?;
        insert.execute(params![
            user,
            seq,
            project,
            recipient,
            actor,
            kind.as_str(),
            item,
            created
        ])?;
    }
    Ok(())
}

/// Everyone but the author who can follow the share.
pub(crate) fn viewers(tx: &Transaction<'_>, share: &str) -> Result<Vec<String>, ApiError> {
    let mut stmt =
        tx.prepare_cached("SELECT membership_id FROM share_viewers WHERE share_id = ?1")?;
    let rows = stmt.query_map([share], |row| row.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Tells the viewers who were not among `before`.
pub(crate) fn session(
    tx: &Transaction<'_>,
    access: &Access,
    share: &str,
    before: &[String],
) -> Result<(), ApiError> {
    let mut new = viewers(tx, share)?;
    new.retain(|viewer| !before.contains(viewer));
    add(tx, access, Kind::Session, share, &new)
}

pub(crate) fn artifact(tx: &Transaction<'_>, access: &Access, id: &str) -> Result<(), ApiError> {
    let mut stmt = tx.prepare_cached(
        "SELECT id FROM memberships WHERE project_id = ?1 AND ended_at IS NULL AND id != ?2",
    )?;
    let rows = stmt.query_map([&access.project.id, access.membership_id()], |r| r.get(0))?;
    let others: Vec<String> = rows.collect::<Result<_, _>>()?;
    add(tx, access, Kind::Artifact, id, &others)
}

pub(crate) fn chat(
    tx: &Transaction<'_>,
    access: &Access,
    offer: &str,
    recipient: &str,
) -> Result<(), ApiError> {
    add(tx, access, Kind::Chat, offer, &[recipient.to_owned()])
}

/// Tells `people` what the caller did with something of theirs. Never the caller, nor who left the project.
pub(crate) fn theirs(
    tx: &Transaction<'_>,
    access: &Access,
    (kind, item): (Kind, &str),
    people: &[&str],
) -> Result<(), ApiError> {
    let mut told = Vec::new();
    for &person in people {
        if person != access.membership_id()
            && !told.iter().any(|id| id == person)
            && is_live_membership(tx, &access.project.id, person)?
        {
            told.push(person.to_owned());
        }
    }
    add(tx, access, kind, item, &told)
}

/// The number of the caller's newest notice. It never goes back.
pub(crate) fn latest(tx: &Transaction<'_>, user: &str) -> Result<i64, ApiError> {
    Ok(tx.query_row(
        "SELECT notices_seq FROM users WHERE id = ?1",
        [user],
        |row| row.get(0),
    )?)
}

/// Notices after `since`, oldest first, leaving out what the caller can no longer open.
pub(crate) fn after(tx: &Transaction<'_>, user: &str, since: i64) -> Result<News, ApiError> {
    let mut stmt = tx.prepare(
        "SELECT n.seq, n.kind, n.project_id, n.item_id, n.actor_id, u.name, n.created_at,
           CASE n.kind
             WHEN 'session' THEN EXISTS (SELECT 1 FROM share_viewers v
               WHERE v.share_id = n.item_id AND v.membership_id = n.recipient_id)
             WHEN 'artifact' THEN EXISTS (SELECT 1 FROM artifacts a
               WHERE a.id = n.item_id AND a.archived = 0)
             WHEN 'done' THEN EXISTS (SELECT 1 FROM issues i
               WHERE i.id = n.item_id AND i.status = 'done')
             WHEN 'comment' THEN 1
             WHEN 'review' THEN EXISTS (SELECT 1 FROM artifact_reviews r
               JOIN artifacts a ON a.id = r.artifact_id AND a.archived = 0 WHERE r.id = n.item_id)
             ELSE EXISTS (SELECT 1 FROM handoff_offers o
               WHERE o.id = n.item_id AND o.status = 'pending' AND o.expires_at > ?3)
           END
         FROM notices n
         JOIN memberships m ON m.id = n.recipient_id AND m.ended_at IS NULL
         JOIN memberships a ON a.id = n.actor_id JOIN users u ON u.id = a.user_id
         WHERE n.user_id = ?1 AND n.seq > ?2 ORDER BY n.seq LIMIT ?4",
    )?;
    let read = |row: &rusqlite::Row<'_>| {
        let notice = Notice {
            id: row.get(0)?,
            kind: row.get(1)?,
            project_id: row.get(2)?,
            item_id: row.get(3)?,
            from: Sender {
                membership_id: row.get(4)?,
                name: row.get(5)?,
            },
            created_at: row.get(6)?,
        };
        Ok((notice, row.get::<_, bool>(7)?))
    };
    let rows = stmt.query_map(params![user, since, now(), PAGE as i64], read)?;
    let page: Vec<(Notice, bool)> = rows.collect::<Result<_, _>>()?;
    let cursor = match page.last() {
        Some((last, _)) if page.len() == PAGE => last.id,
        _ => latest(tx, user)?,
    };
    let open = page.into_iter().filter(|(_, open)| *open);
    Ok(News {
        notices: open.map(|(notice, _)| notice).collect(),
        cursor,
    })
}
