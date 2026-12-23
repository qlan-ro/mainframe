use chrono::Utc;
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Serialize;

use crate::secret::{generate, hash};
use crate::store::{ensure_user, new_id};
use crate::{ApiError, CloudStore, VerifiedMember};

const ACCESS_SECONDS: i64 = 15 * 60;
const SESSION_SECONDS: i64 = 90 * 86400;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionGrant {
    access_token: String,
    refresh_token: String,
    expires_in: i64,
    refresh_expires_in: i64,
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
    };
    tx.execute(
        "INSERT INTO sessions(id,user_id,access_hash,access_until,expires)
         VALUES (?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET
         access_hash=excluded.access_hash, access_until=excluded.access_until",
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
            issue(tx, &new_id(), &user, now, now + SESSION_SECONDS)
        })
        .await
    }

    pub async fn authenticate(&self, secret: &str) -> Result<VerifiedMember, ApiError> {
        let digest = hash(secret);
        self.transact(move |tx| {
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
        self.transact(move |tx| {
            let now = Utc::now().timestamp();
            let found = tx
                .query_row(
                    "SELECT s.id,s.user_id,s.expires,t.used FROM refresh_tokens t
                 JOIN sessions s ON s.id=t.session_id WHERE t.digest=?1 AND s.expires>?2",
                    params![digest, now],
                    |row| {
                        Ok((
                            row.get::<_, String>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, i64>(2)?,
                            row.get::<_, bool>(3)?,
                        ))
                    },
                )
                .optional()?;
            let Some((id, user, expires, used)) = found else {
                return Ok(None);
            };
            if used {
                tx.execute("DELETE FROM sessions WHERE id=?1", [id])?;
                // Returning an error inside transact would roll back the revocation.
                return Ok(None);
            }
            tx.execute("UPDATE refresh_tokens SET used=1 WHERE digest=?1", [digest])?;
            issue(tx, &id, &user, now, expires).map(Some)
        })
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
