use chrono::Utc;
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Serialize;

use crate::secret::{generate, hash};
use crate::store::{ensure_user, new_id};
use crate::{ApiError, CloudStore, VerifiedMember};

const ACCESS_SECONDS: i64 = 15 * 60;
const SESSION_SECONDS: i64 = 90 * 86400;
/// How long a spent refresh token may ask again for an answer that got lost.
const GRACE_SECONDS: i64 = 60;
const SESSIONS_PER_USER: i64 = 100;
/// More than a session needs in its 90 days when it refreshes every 15 minutes.
const SPENT_TOKENS_PER_SESSION: i64 = 10_000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionGrant {
    access_token: String,
    refresh_token: String,
    expires_in: i64,
    refresh_expires_in: i64,
    #[serde(skip)]
    session: String,
}

impl SessionGrant {
    /// Names the session for `CloudStore::repeat_sign_in`.
    pub fn session(&self) -> &str {
        &self.session
    }
}

fn issue(
    tx: &Transaction<'_>,
    session: &str,
    user: &str,
    now: i64,
    expires: i64,
) -> Result<SessionGrant, ApiError> {
    let grant = SessionGrant {
        access_token: generate(),
        refresh_token: generate(),
        expires_in: ACCESS_SECONDS.min(expires - now),
        refresh_expires_in: expires - now,
        session: session.to_owned(),
    };
    tx.execute(
        "INSERT INTO sessions(id,user_id,access_hash,access_until,expires)
         VALUES (?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET
         access_hash=excluded.access_hash, access_until=excluded.access_until, access_used=0",
        params![
            session,
            user,
            hash(&grant.access_token),
            now + grant.expires_in,
            expires
        ],
    )?;
    tx.execute(
        "INSERT INTO refresh_tokens(digest,session_id) VALUES (?1,?2)",
        params![hash(&grant.refresh_token), session],
    )?;
    Ok(grant)
}

struct Spent {
    session: String,
    user: String,
    expires: i64,
    used: bool,
    /// The unused token this one was exchanged for, while the grace period lasts.
    unclaimed: Option<Vec<u8>>,
}

fn find_refresh(
    tx: &Transaction<'_>,
    digest: &[u8; 32],
    now: i64,
) -> Result<Option<Spent>, ApiError> {
    Ok(tx
        .query_row(
            "SELECT s.id, s.user_id, s.expires, t.used, next.digest
             FROM refresh_tokens t JOIN sessions s ON s.id=t.session_id
             LEFT JOIN refresh_tokens next ON next.digest=t.successor
               AND next.used=0 AND s.access_used=0 AND t.used_at>?2-?3
             WHERE t.digest=?1 AND s.expires>?2",
            params![digest, now, GRACE_SECONDS],
            |row| {
                Ok(Spent {
                    session: row.get(0)?,
                    user: row.get(1)?,
                    expires: row.get(2)?,
                    used: row.get(3)?,
                    unclaimed: row.get(4)?,
                })
            },
        )
        .optional()?)
}

/// Exchanges a refresh token, or returns `None` after revoking a reused one's session.
fn rotate(
    tx: &Transaction<'_>,
    digest: &[u8; 32],
    now: i64,
) -> Result<Option<SessionGrant>, ApiError> {
    let Some(token) = find_refresh(tx, digest, now)? else {
        return Ok(None);
    };
    match (token.used, &token.unclaimed) {
        (true, None) => {
            tx.execute("DELETE FROM sessions WHERE id=?1", [token.session])?;
            // Returning an error inside transact would roll back the revocation.
            return Ok(None);
        }
        // Replaced without a successor, so whoever holds the lost answer trips reuse detection.
        (true, Some(lost)) => {
            tx.execute("UPDATE refresh_tokens SET used=1 WHERE digest=?1", [lost])?;
        }
        (false, _) => {}
    }
    let grant = issue(tx, &token.session, &token.user, now, token.expires)?;
    let successor = (!token.used).then(|| hash(&grant.refresh_token));
    tx.execute(
        "UPDATE refresh_tokens SET used=1, used_at=?2, successor=?3 WHERE digest=?1",
        params![digest, now, successor],
    )?;
    tx.execute(
        "DELETE FROM refresh_tokens WHERE session_id=?1 AND used=1 AND rowid<=(
           SELECT rowid FROM refresh_tokens WHERE session_id=?1
           ORDER BY rowid DESC LIMIT 1 OFFSET ?2)",
        params![token.session, SPENT_TOKENS_PER_SESSION],
    )?;
    Ok(Some(grant))
}

/// Replaces the grant of a sign-in, or returns `None` once anyone used it.
fn reissue(
    tx: &Transaction<'_>,
    session: &str,
    now: i64,
) -> Result<Option<SessionGrant>, ApiError> {
    let unused = tx
        .query_row(
            "SELECT user_id, expires FROM sessions s
             WHERE id=?1 AND access_used=0 AND expires>?2 AND NOT EXISTS (
               SELECT 1 FROM refresh_tokens t WHERE t.session_id=s.id AND t.used_at IS NOT NULL)",
            params![session, now],
            |row| Ok((row.get::<_, String>(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((user, expires)) = unused else {
        return Ok(None);
    };
    // Without a successor, so whoever holds the lost answer trips reuse detection.
    tx.execute(
        "UPDATE refresh_tokens SET used=1 WHERE session_id=?1",
        [session],
    )?;
    issue(tx, session, &user, now, expires).map(Some)
}

pub(crate) fn session_live(tx: &Transaction<'_>, id: Option<&str>) -> Result<bool, ApiError> {
    let Some(id) = id else { return Ok(true) };
    Ok(tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM sessions WHERE id=?1 AND expires>unixepoch())",
        [id],
        |r| r.get(0),
    )?)
}

impl CloudStore {
    pub async fn sign_in(&self, member: VerifiedMember) -> Result<SessionGrant, ApiError> {
        self.transact(move |tx| {
            let user = ensure_user(tx, &member)?;
            let now = Utc::now().timestamp();
            tx.execute("DELETE FROM sessions WHERE expires<=?1", [now])?;
            let grant = issue(tx, &new_id(), &user, now, now + SESSION_SECONDS)?;
            tx.execute(
                "DELETE FROM sessions WHERE user_id=?1 AND id NOT IN (
                   SELECT id FROM sessions WHERE user_id=?1
                   ORDER BY expires DESC, rowid DESC LIMIT ?2)",
                params![user, SESSIONS_PER_USER],
            )?;
            Ok(grant)
        })
        .await
    }

    /// Answers a sign-in again whose first answer got lost, for the same session.
    pub async fn repeat_sign_in(&self, session: String) -> Result<Option<SessionGrant>, ApiError> {
        self.transact(move |tx| reissue(tx, &session, Utc::now().timestamp()))
            .await
    }

    pub async fn authenticate(&self, secret: &str) -> Result<VerifiedMember, ApiError> {
        let digest = hash(secret);
        self.transact(move |tx| {
            tx.execute(
                "UPDATE sessions SET access_used=1 WHERE access_hash=?1 AND access_used=0",
                [digest],
            )?;
            tx.query_row(
                "SELECT u.subject,u.name,s.id FROM sessions s JOIN users u ON u.id=s.user_id
                 WHERE s.access_hash=?1 AND s.access_until>unixepoch() AND s.expires>unixepoch()",
                [digest],
                |row| {
                    Ok(VerifiedMember {
                        subject: row.get(0)?,
                        name: row.get(1)?,
                        session_id: Some(row.get(2)?),
                    })
                },
            )
            .optional()?
            .ok_or_else(ApiError::unauthenticated)
        })
        .await
    }

    pub async fn refresh(&self, secret: &str) -> Result<SessionGrant, ApiError> {
        let digest = hash(secret);
        self.transact(move |tx| rotate(tx, &digest, Utc::now().timestamp()))
            .await?
            .ok_or_else(ApiError::unauthenticated)
    }

    pub async fn sign_out(&self, member: VerifiedMember, everywhere: bool) -> Result<(), ApiError> {
        let id = member.session_id.ok_or_else(ApiError::unauthenticated)?;
        self.transact(move |tx| {
            if everywhere {
                tx.execute(
                    "DELETE FROM sessions WHERE user_id=(SELECT user_id FROM sessions WHERE id=?1)",
                    [id],
                )?;
            } else {
                tx.execute("DELETE FROM sessions WHERE id=?1", [id])?;
            }
            Ok(())
        })
        .await
    }
}
