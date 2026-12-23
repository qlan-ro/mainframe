use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, SecondsFormat, Utc};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use tokio::time::Instant;

use crate::access::Access;
use crate::{ApiError, CloudStore};

const LIFETIME: Duration = Duration::from_secs(300);
const MAX_PER_WORKSPACE: usize = 32;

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
struct Session {
    user_id: String,
    session_id: Option<String>,
    project: String,
    worker: String,
    workspace: String,
    member: String,
    revision: i64,
    deadline: Instant,
    expires: DateTime<Utc>,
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
        })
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

    fn authorized(&self, tx: &Transaction<'_>) -> Result<bool, ApiError> {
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
pub(crate) struct Tickets(Mutex<HashMap<String, Session>>);

impl Tickets {
    fn lock(&self) -> Result<MutexGuard<'_, HashMap<String, Session>>, ApiError> {
        self.0.lock().map_err(|_| ApiError::internal())
    }

    pub(crate) fn issue(
        &self,
        tx: &Transaction<'_>,
        access: &Access,
        worker: &str,
    ) -> Result<Issued, ApiError> {
        let session = Session::new(tx, access, worker)?;
        let older = self
            .lock()?
            .values()
            .any(|entry| entry.workspace == session.workspace && entry.revision < session.revision);
        let revoked = if older {
            session.last_revocation(tx)?
        } else {
            0
        };
        let mut tickets = self.lock()?;
        tickets.retain(|_, entry| {
            entry.live() && (entry.workspace != session.workspace || entry.revision > revoked)
        });
        let count = tickets
            .values()
            .filter(|s| s.workspace == session.workspace)
            .count();
        if count >= MAX_PER_WORKSPACE
            || crate::limits::ticket_limit(
                access,
                crate::limits::WORKER_TICKETS_PER_PERSON,
                tickets
                    .values()
                    .map(|s| (s.user_id.as_str(), s.project.as_str())),
            )
        {
            return Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "ticket_limit",
                "Too many active worker tickets. Try again shortly.",
            ));
        }
        let issued = Issued {
            ticket: URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>()),
            workspace_id: session.workspace.clone(),
            expires_at: session.expires.to_rfc3339_opts(SecondsFormat::Millis, true),
        };
        tickets.insert(issued.ticket.clone(), session);
        Ok(issued)
    }

    pub(crate) fn release(
        &self,
        access: &Access,
        worker: &str,
        ticket: &str,
    ) -> Result<(), ApiError> {
        let mut tickets = self.lock()?;
        if let Some(session) = tickets.get(ticket)
            && session.member == access.membership_id()
            && session.project == access.project.id
            && session.worker == worker
        {
            tickets.remove(ticket);
        }
        Ok(())
    }

    pub(crate) async fn check(&self, store: &CloudStore, input: Check) -> Result<bool, ApiError> {
        let session = self
            .lock()?
            .get(&input.ticket)
            .filter(|s| s.matches(&input))
            .cloned();
        let Some(session) = session else {
            return Ok(false);
        };
        let active = store.transact(move |tx| session.authorized(tx)).await?;
        // A sign-out can release this ticket while the database check is in flight.
        Ok(active && self.lock()?.get(&input.ticket).is_some_and(Session::live))
    }
}
