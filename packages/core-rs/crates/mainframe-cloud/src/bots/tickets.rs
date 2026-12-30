use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, SecondsFormat, Utc};
use rusqlite::{OptionalExtension, Row, Transaction};
use serde::{Deserialize, Serialize};
use tokio::time::Instant;

use crate::access::Access;
use crate::knowledge;
use crate::workers::tickets::{last_revocation, live_grant};
use crate::{ApiError, CloudStore};

const LIFETIME: Duration = Duration::from_secs(300);
const MAX_PER_BOT: usize = 32;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Issued {
    ticket: String,
    expires_at: String,
    bot_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Check {
    project_id: String,
    worker_id: String,
    bot_id: String,
    ticket: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    active: bool,
    #[serde(flatten, skip_serializing_if = "Option::is_none")]
    grant: Option<Grant>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Grant {
    membership_id: String,
    bot: Definition,
    project_instructions: String,
    project_knowledge: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Definition {
    id: String,
    project_id: String,
    worker_id: String,
    sandbox_id: String,
    audience_revision: i64,
    name: String,
    instructions: String,
    adapter_id: Option<String>,
    model: Option<String>,
    skills: Vec<String>,
    /// The worker still shows the conversations and refuses every message.
    removed: bool,
}

#[derive(Clone)]
struct Session {
    user_id: String,
    session_id: Option<String>,
    project: String,
    worker: String,
    bot: String,
    member: String,
    revision: i64,
    deadline: Instant,
    expires: DateTime<Utc>,
}

impl Session {
    fn new(
        tx: &Transaction<'_>,
        access: &Access,
        worker: &str,
        bot: &str,
    ) -> Result<Self, ApiError> {
        let project = &access.project.id;
        let member = access.membership_id();
        let (_, revision) = live_grant(tx, project, worker, member)?.ok_or_else(|| {
            ApiError::not_found("bot_not_found", "This shared bot is unavailable.")
        })?;
        let expires = Utc::now() + LIFETIME;
        Ok(Self {
            user_id: access.user_id.clone(),
            session_id: access.session_id.clone(),
            project: project.clone(),
            worker: worker.to_owned(),
            bot: bot.to_owned(),
            member: member.to_owned(),
            revision,
            deadline: Instant::now() + LIFETIME,
            expires,
        })
    }

    fn matches(&self, input: &Check) -> bool {
        self.project == input.project_id
            && self.worker == input.worker_id
            && self.bot == input.bot_id
            && self.live()
    }

    fn live(&self) -> bool {
        self.deadline > Instant::now() && self.expires > Utc::now()
    }

    fn at_limit(&self, access: &Access, tickets: &HashMap<String, Self>) -> bool {
        let same_bot = |s: &&Self| s.member == self.member && s.bot == self.bot;
        tickets.values().filter(same_bot).count() >= MAX_PER_BOT
            || crate::limits::ticket_limit(
                access,
                crate::limits::BOT_TICKETS_PER_PERSON,
                tickets
                    .values()
                    .map(|s| (s.user_id.as_str(), s.project.as_str())),
            )
    }

    /// An older ticket of the same app for the same bot, as a restart leaves one.
    fn left_behind_by(&self, newer: &Self) -> bool {
        self.session_id.is_some()
            && self.session_id == newer.session_id
            && self.member == newer.member
            && self.bot == newer.bot
    }

    /// A revocation after issue ends the ticket even if access was restored since.
    fn audience_revision(&self, tx: &Transaction<'_>) -> Result<Option<i64>, ApiError> {
        let Some((_, revision)) = live_grant(tx, &self.project, &self.worker, &self.member)? else {
            return Ok(None);
        };
        Ok((revision == self.revision
            || last_revocation(tx, &self.worker, &self.member)? < self.revision)
            .then_some(revision))
    }

    /// `None` once the audience no longer includes the member.
    fn definition(
        &self,
        tx: &Transaction<'_>,
        worker_revision: i64,
    ) -> Result<Option<Definition>, ApiError> {
        let read = |row: &Row<'_>| {
            let definition = Definition {
                id: self.bot.clone(),
                project_id: self.project.clone(),
                worker_id: self.worker.clone(),
                sandbox_id: row.get(0)?,
                name: row.get(1)?,
                instructions: row.get(2)?,
                adapter_id: row.get(3)?,
                model: row.get(4)?,
                audience_revision: worker_revision + row.get::<_, i64>(5)?,
                removed: row.get(6)?,
                skills: Vec::new(),
            };
            Ok((definition, row.get::<_, String>(7)?))
        };
        let found = tx
            .query_row(
                "SELECT sandbox_id, name, instructions, adapter_id, model, audience_changes,
                   removed_at IS NOT NULL, skills FROM shared_bots b
                 JOIN shared_bot_viewers v ON v.bot_id = b.id AND v.membership_id = ?4
                 WHERE b.id = ?1 AND b.project_id = ?2 AND b.worker_id = ?3",
                [&self.bot, &self.project, &self.worker, &self.member],
                read,
            )
            .optional()?;
        let Some((mut definition, skills)) = found else {
            return Ok(None);
        };
        definition.skills = serde_json::from_str(&skills).map_err(|_| ApiError::internal())?;
        Ok(Some(definition))
    }

    fn grant(&self, tx: &Transaction<'_>) -> Result<Option<Grant>, ApiError> {
        if !crate::sessions::session_live(tx, self.session_id.as_deref())? {
            return Ok(None);
        }
        let Some(revision) = self.audience_revision(tx)? else {
            return Ok(None);
        };
        let Some(bot) = self.definition(tx, revision)? else {
            return Ok(None);
        };
        let knowledge = knowledge::for_project(tx, &self.project)?;
        Ok(Some(Grant {
            membership_id: self.member.clone(),
            bot,
            project_instructions: knowledge.instructions,
            project_knowledge: knowledge.entries.into_iter().map(|e| e.text).collect(),
        }))
    }
}

/// Single-bot tickets, kept apart from private worker tickets so neither verifies as the other.
#[derive(Default)]
pub(crate) struct BotTickets(Mutex<HashMap<String, Session>>);

impl BotTickets {
    fn lock(&self) -> Result<MutexGuard<'_, HashMap<String, Session>>, ApiError> {
        self.0.lock().map_err(|_| ApiError::internal())
    }

    /// Issues a ticket for a bot the caller can already see through `bots::get`.
    pub(crate) fn issue(
        &self,
        tx: &Transaction<'_>,
        access: &Access,
        worker: &str,
        bot: &str,
    ) -> Result<Issued, ApiError> {
        let session = Session::new(tx, access, worker, bot)?;
        let revoked = last_revocation(tx, worker, access.membership_id())?;
        let mut tickets = self.lock()?;
        tickets.retain(|_, s| {
            s.live()
                && (s.member != session.member
                    || s.worker != session.worker
                    || s.revision > revoked)
        });
        if session.at_limit(access, &tickets) {
            tickets.retain(|_, s| !s.left_behind_by(&session));
        }
        if session.at_limit(access, &tickets) {
            return Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "ticket_limit",
                "Too many active shared bot tickets. Try again shortly.",
            ));
        }
        let issued = Issued {
            ticket: URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>()),
            expires_at: session.expires.to_rfc3339_opts(SecondsFormat::Millis, true),
            bot_id: bot.to_owned(),
        };
        tickets.insert(issued.ticket.clone(), session);
        Ok(issued)
    }

    /// Ends the tickets of members who left the bot's audience, so none revives if they return.
    pub(crate) fn keep_only(&self, bot: &str, viewers: &[String]) -> Result<(), ApiError> {
        self.lock()?
            .retain(|_, s| s.bot != bot || viewers.contains(&s.member));
        Ok(())
    }

    pub(crate) fn release(&self, access: &Access, bot: &str, ticket: &str) -> Result<(), ApiError> {
        let mut tickets = self.lock()?;
        if let Some(session) = tickets.get(ticket)
            && session.member == access.membership_id()
            && session.project == access.project.id
            && session.bot == bot
        {
            tickets.remove(ticket);
        }
        Ok(())
    }

    pub(crate) async fn check(&self, store: &CloudStore, input: Check) -> Result<Status, ApiError> {
        let session = self
            .lock()?
            .get(&input.ticket)
            .filter(|s| s.matches(&input))
            .cloned();
        let inactive = Status {
            active: false,
            grant: None,
        };
        let Some(session) = session else {
            return Ok(inactive);
        };
        let grant = store.transact(move |tx| session.grant(tx)).await?;
        // A release can remove this ticket while the database check is in flight.
        let held = self.lock()?.get(&input.ticket).is_some_and(Session::live);
        match grant {
            Some(grant) if held => Ok(Status {
                active: true,
                grant: Some(grant),
            }),
            _ => Ok(inactive),
        }
    }
}
