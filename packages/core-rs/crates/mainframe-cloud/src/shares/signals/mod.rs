mod sdp;

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, Once};
use std::time::Duration;

use axum::http::StatusCode;
use rusqlite::Transaction;
use serde::Serialize;
use tokio::time::Instant;

use super::{Share, read, unavailable};
use crate::ApiError;
use crate::access::Access;
use crate::store::new_id;
pub(crate) use sdp::Description;

const MAX_LINKS: usize = 4096;
const TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Created {
    connection_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Pending {
    connection_id: String,
    viewer_membership_id: String,
    sdp: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    viewer_membership_id: String,
    answer: Option<String>,
}

enum Exchange {
    Offer(String),
    Answer(String),
}

struct Link {
    user_id: String,
    project: String,
    share: String,
    revision: i64,
    owner: String,
    viewer: String,
    owner_seen: Instant,
    viewer_seen: Instant,
    exchange: Exchange,
}

impl Link {
    fn live(&self) -> bool {
        self.owner_seen.elapsed() < TIMEOUT && self.viewer_seen.elapsed() < TIMEOUT
    }

    fn authorized(
        &self,
        tx: &Transaction<'_>,
        share: &Share,
        actor: &str,
    ) -> Result<bool, ApiError> {
        if self.project != share.project_id
            || self.share != share.id
            || self.revision != share.revision
            || self.owner != share.owner_id
        {
            return Ok(false);
        }
        if actor == self.viewer {
            return Ok(true);
        }
        Ok(actor == self.owner && read::can_view(tx, share, &self.viewer)?)
    }
}

type Links = BTreeMap<String, Link>;

#[derive(Default)]
pub(crate) struct Signals {
    links: Mutex<Links>,
    start: Once,
}

impl Signals {
    fn start_cleanup(self: &Arc<Self>) {
        self.start.call_once(|| {
            let weak = Arc::downgrade(self);
            tokio::spawn(async move {
                loop {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    let Some(state) = weak.upgrade() else { break };
                    if let Ok(mut links) = state.links.try_lock() {
                        links.retain(|_, link| link.live());
                    }
                }
            });
        });
    }

    pub(crate) fn with_share<T>(
        self: &Arc<Self>,
        tx: &Transaction<'_>,
        access: &Access,
        id: &str,
        op: impl FnOnce(&mut Session<'_>) -> Result<T, ApiError>,
    ) -> Result<T, ApiError> {
        let share = read::get(tx, access, id)?;
        self.start_cleanup();
        let mut links = self.links.lock().map_err(|_| ApiError::internal())?;
        links.retain(|_, link| link.live());
        op(&mut Session {
            tx,
            share,
            actor: access.membership_id(),
            user_id: &access.user_id,
            links: &mut links,
        })
    }
}

pub(crate) struct Session<'a> {
    tx: &'a Transaction<'a>,
    share: Share,
    actor: &'a str,
    user_id: &'a str,
    links: &'a mut Links,
}

fn missing() -> ApiError {
    ApiError::not_found("connection_not_found", "This connection is unavailable.")
}

impl Session<'_> {
    fn link(&mut self, id: &str) -> Result<&mut Link, ApiError> {
        let link = self.links.get_mut(id).ok_or_else(missing)?;
        if !link.authorized(self.tx, &self.share, self.actor)? {
            return Err(missing());
        }
        Ok(link)
    }

    fn at_limit(&self) -> bool {
        let mut viewer = 0;
        let mut person = 0;
        let mut share = 0;
        let mut project = 0;
        for link in self.links.values() {
            person += usize::from(link.user_id == self.user_id);
            project += usize::from(link.project == self.share.project_id);
            if link.share == self.share.id {
                share += 1;
                viewer += usize::from(link.user_id == self.user_id);
            }
        }
        viewer >= 4
            || person >= 32
            || share >= 64
            || project >= 256
            || self.links.len() >= MAX_LINKS
    }

    pub(crate) fn offer(&mut self, input: Description) -> Result<Created, ApiError> {
        if self.actor == self.share.owner_id
            && !self.tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM branch_sources WHERE share_id = ?1)",
                [&self.share.id],
                |row| row.get::<_, bool>(0),
            )?
        {
            return Err(unavailable());
        }
        let offer = input.offer()?;
        if self.at_limit() {
            return Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "connection_limit",
                "Too many live connections. Try again shortly.",
            ));
        }
        let connection_id = new_id();
        let now = Instant::now();
        self.links.insert(
            connection_id.clone(),
            Link {
                user_id: self.user_id.to_owned(),
                project: self.share.project_id.clone(),
                share: self.share.id.clone(),
                owner: self.share.owner_id.clone(),
                revision: self.share.revision,
                viewer: self.actor.to_owned(),
                exchange: Exchange::Offer(offer),
                owner_seen: now,
                viewer_seen: now,
            },
        );
        Ok(Created { connection_id })
    }

    pub(crate) fn pending(&self) -> Result<Vec<Pending>, ApiError> {
        if self.actor != self.share.owner_id {
            return Err(unavailable());
        }
        let mut result = Vec::new();
        for (id, link) in self.links.iter() {
            if let Exchange::Offer(sdp) = &link.exchange
                && link.authorized(self.tx, &self.share, self.actor)?
            {
                result.push(Pending {
                    connection_id: id.clone(),
                    viewer_membership_id: link.viewer.clone(),
                    sdp: sdp.clone(),
                });
            }
        }
        Ok(result)
    }

    pub(crate) fn answer(&mut self, id: &str, input: Description) -> Result<(), ApiError> {
        if self.actor != self.share.owner_id {
            return Err(unavailable());
        }
        let link = self.link(id)?;
        if matches!(link.exchange, Exchange::Answer(_)) {
            return Err(ApiError::conflict(
                "already_answered",
                "This offer already has an answer.",
            ));
        }
        link.exchange = Exchange::Answer(input.answer()?);
        link.owner_seen = Instant::now();
        Ok(())
    }

    pub(crate) fn check(&mut self, id: &str, from_source: bool) -> Result<Status, ApiError> {
        let actor = self.actor;
        let link = self.link(id)?;
        let now = Instant::now();
        if actor == link.viewer && !from_source {
            link.viewer_seen = now;
        }
        let answer = match &link.exchange {
            Exchange::Offer(_) => None,
            Exchange::Answer(sdp) => {
                if actor == link.owner && (from_source || actor != link.viewer) {
                    link.owner_seen = now;
                }
                Some(sdp.clone())
            }
        };
        Ok(Status {
            viewer_membership_id: link.viewer.clone(),
            answer,
        })
    }

    /// The worker's own end of its share, as when its owner revokes it.
    pub(crate) fn end(&mut self) -> Result<(), ApiError> {
        if self.actor != self.share.owner_id {
            return Err(unavailable());
        }
        super::end(
            self.tx,
            &self.share.project_id,
            &self.share.owner_id,
            &self.share.id,
        )?;
        let share = &self.share.id;
        self.links.retain(|_, link| &link.share != share);
        Ok(())
    }

    pub(crate) fn close(&mut self, id: &str) -> Result<(), ApiError> {
        self.link(id)?;
        self.links.remove(id);
        Ok(())
    }
}
