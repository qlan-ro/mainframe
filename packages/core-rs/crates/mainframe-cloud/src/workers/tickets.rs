use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, SecondsFormat, Utc};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use tokio::time::Instant;

use super::held::Held;
use super::streams::StreamCheck;
use crate::access::Access;
use crate::{ApiError, CloudStore};

const LIFETIME: Duration = Duration::from_secs(300);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Issued {
    ticket: String,
    workspace_id: String,
    expires_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Check {
    ticket: String,
    project_id: String,
    worker_id: String,
    workspace_id: String,
}

impl Check {
    pub(crate) fn workspace(&self) -> &str {
        &self.workspace_id
    }
}

#[derive(Clone)]
pub(super) struct Session {
    pub(super) user_id: String,
    session_id: Option<String>,
    pub(super) project: String,
    pub(super) worker: String,
    pub(super) workspace: String,
    member: String,
    revision: i64,
    pub(super) deadline: Instant,
    expires: DateTime<Utc>,
    /// Names the connections opened with this ticket. A renewal hands it on.
    pub(super) stream: String,
}

fn secret() -> String {
    URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>())
}

pub(crate) fn live_grant(
    tx: &Transaction<'_>,
    project: &str,
    worker: &str,
    member: &str,
) -> Result<Option<(String, i64)>, ApiError> {
    Ok(tx
        .query_row(
            "SELECT g.workspace_id, w.revision FROM live_worker_grants g
         JOIN project_workers w ON w.id = g.worker_id
         WHERE g.project_id = ?1 AND g.worker_id = ?2 AND g.membership_id = ?3",
            [project, worker, member],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?)
}

/// The worker revision just before the member's latest revocation, or 0.
pub(crate) fn last_revocation(
    tx: &Transaction<'_>,
    worker: &str,
    member: &str,
) -> Result<i64, ApiError> {
    // Grant edits record the worker revision just before the change.
    Ok(tx.query_row(
        "SELECT COALESCE(MAX(revision), 0) FROM worker_requests
         WHERE worker_id = ?1 AND membership_id = ?2 AND granted = 0",
        params![worker, member],
        |row| row.get(0),
    )?)
}

impl Session {
    fn new(tx: &Transaction<'_>, access: &Access, worker: &str) -> Result<Self, ApiError> {
        let project = &access.project.id;
        let member = access.membership_id();
        let (workspace, revision) = live_grant(tx, project, worker, member)?.ok_or_else(|| {
            ApiError::not_found("worker_not_found", "This worker is unavailable.")
        })?;
        Ok(Self {
            user_id: access.user_id.clone(),
            session_id: access.session_id.clone(),
            project: project.clone(),
            worker: worker.to_owned(),
            workspace,
            member: member.to_owned(),
            revision,
            deadline: Instant::now() + LIFETIME,
            expires: Utc::now() + LIFETIME,
            stream: secret(),
        })
    }

    fn held_by(&self, access: &Access, worker: &str) -> bool {
        self.member == access.membership_id()
            && self.project == access.project.id
            && self.worker == worker
    }

    fn matches(&self, input: &Check) -> bool {
        self.project == input.project_id
            && self.worker == input.worker_id
            && self.workspace == input.workspace_id
            && self.live()
    }

    fn live(&self) -> bool {
        self.deadline > Instant::now() && self.expires > Utc::now()
    }

    fn last_revocation(&self, tx: &Transaction<'_>) -> Result<i64, ApiError> {
        last_revocation(tx, &self.worker, &self.member)
    }

    pub(super) fn authorized(&self, tx: &Transaction<'_>) -> Result<bool, ApiError> {
        if !crate::sessions::session_live(tx, self.session_id.as_deref())? {
            return Ok(false);
        }
        let Some((workspace, revision)) =
            live_grant(tx, &self.project, &self.worker, &self.member)?
        else {
            return Ok(false);
        };
        Ok(workspace == self.workspace
            && (revision == self.revision || self.last_revocation(tx)? < self.revision))
    }
}

#[derive(Default)]
pub(crate) struct Tickets(Mutex<Held>);

impl Tickets {
    fn lock(&self) -> Result<MutexGuard<'_, Held>, ApiError> {
        self.0.lock().map_err(|_| ApiError::internal())
    }

    /// The streams of `ticket`, if this sign-in opened them and may keep them.
    fn renewed(
        &self,
        tx: &Transaction<'_>,
        access: &Access,
        worker: &str,
        ticket: &str,
    ) -> Result<Option<String>, ApiError> {
        let found = self.lock()?.find(ticket).cloned();
        let Some(old) =
            found.filter(|old| old.held_by(access, worker) && old.session_id == access.session_id)
        else {
            return Ok(None);
        };
        Ok(old.authorized(tx)?.then_some(old.stream))
    }

    /// `renews` names the ticket this one replaces, so that its open streams stay.
    pub(crate) fn issue(
        &self,
        tx: &Transaction<'_>,
        access: &Access,
        worker: &str,
        renews: Option<&str>,
    ) -> Result<Issued, ApiError> {
        let mut session = Session::new(tx, access, worker)?;
        if let Some(ticket) = renews
            && let Some(stream) = self.renewed(tx, access, worker, ticket)?
        {
            session.stream = stream;
        }
        let older =
            self.lock()?.tickets.values().any(|entry| {
                entry.workspace == session.workspace && entry.revision < session.revision
            });
        let revoked = if older {
            session.last_revocation(tx)?
        } else {
            0
        };
        let mut held = self.lock()?;
        held.streams.forget_idle();
        held.tickets.retain(|_, entry| {
            entry.live() && (entry.workspace != session.workspace || entry.revision > revoked)
        });
        if held.full(access, &session.workspace) {
            return Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "ticket_limit",
                "Too many active worker tickets. Try again shortly.",
            ));
        }
        let issued = Issued {
            ticket: secret(),
            workspace_id: session.workspace.clone(),
            expires_at: session.expires.to_rfc3339_opts(SecondsFormat::Millis, true),
        };
        held.streams.hand_on(&issued.ticket, &session);
        held.tickets.insert(issued.ticket.clone(), session);
        Ok(issued)
    }

    /// Ends the ticket, and its streams too unless another ticket already `renewed` it.
    pub(crate) fn release(
        &self,
        access: &Access,
        worker: &str,
        ticket: &str,
        renewed: bool,
    ) -> Result<(), ApiError> {
        let mut held = self.lock()?;
        let Some(session) = held.find(ticket).filter(|s| s.held_by(access, worker)) else {
            return Ok(());
        };
        let stream = session.stream.clone();
        if renewed {
            held.tickets.remove(ticket);
        } else {
            // Also a renewal whose answer never reached the person who signed out.
            held.tickets.retain(|_, entry| entry.stream != stream);
            held.streams.end(&stream);
        }
        Ok(())
    }

    /// Names the stream an active ticket opens.
    pub(crate) async fn check(
        &self,
        store: &CloudStore,
        input: Check,
    ) -> Result<Option<String>, ApiError> {
        let session = self
            .lock()?
            .tickets
            .get(&input.ticket)
            .filter(|s| s.matches(&input))
            .cloned();
        let Some(session) = session else {
            return Ok(None);
        };
        let asked = session.clone();
        let active = store.transact(move |tx| asked.authorized(tx)).await?;
        let mut held = self.lock()?;
        // A sign-out can release this ticket while the database check is in flight.
        let live = held.tickets.get(&input.ticket).is_some_and(Session::live);
        if !active || !live {
            return Ok(None);
        }
        let stream = session.stream.clone();
        held.streams.admit(input.ticket, session);
        Ok(Some(stream))
    }

    /// Whether a stream may stay open, whatever became of the ticket that opened it.
    pub(crate) async fn check_stream(
        &self,
        store: &CloudStore,
        input: StreamCheck,
    ) -> Result<bool, ApiError> {
        let Some(session) = self.lock()?.streams.ask(&input).cloned() else {
            return Ok(false);
        };
        let active = store.transact(move |tx| session.authorized(tx)).await?;
        let mut held = self.lock()?;
        if !active {
            held.streams.end(&input.stream);
        }
        // A sign-out can end the stream while the database check is in flight.
        Ok(held.streams.contains(&input.stream))
    }
}
