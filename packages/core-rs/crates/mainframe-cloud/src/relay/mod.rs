mod access;
pub(crate) mod keys;
mod meter;
pub(crate) mod presence;
pub(crate) mod socket;

use crate::{ApiError, access::Access, secret, store::new_id};
use axum::extract::ws::WebSocket;
use mainframe_branch_channel::{Binding, Grant, Kind, Peer};
use rusqlite::Transaction;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, MutexGuard},
};
use tokio::sync::{oneshot, watch};

pub(crate) fn missing() -> ApiError {
    ApiError::not_found("connection_not_found", "This connection is unavailable.")
}

type Admission = oneshot::Sender<WebSocket>;

struct Link {
    binding: Binding,
    viewer_session: Option<String>,
    owner_session: Option<String>,
    worker_ticket: String,
    viewer_ticket: String,
    worker: Option<Admission>,
    viewer: Option<Admission>,
    _cancel: oneshot::Sender<()>,
}

impl Link {
    fn verify(&self, tx: &Transaction<'_>) -> Result<(), ApiError> {
        access::session(
            tx,
            self.viewer_session.as_deref(),
            &self.binding.viewer.user_id,
        )?;
        access::session(
            tx,
            self.owner_session.as_deref(),
            &self.binding.owner.user_id,
        )?;
        access::verify(tx, &self.binding)
    }
}

type Links = HashMap<String, Link>;

#[derive(Default)]
pub(crate) struct Relay {
    links: Mutex<Links>,
    pub(crate) presence: presence::Presence,
    stopping: watch::Sender<bool>,
}

fn capacity(links: &Links, b: &Binding) -> Result<(), ApiError> {
    let viewer = &b.viewer.user_id;
    let owner = &b.owner.user_id;
    let count =
        |test: &dyn Fn(&Binding) -> bool| links.values().filter(|l| test(&l.binding)).count();
    let resource = |item: &Binding| item.kind == b.kind && item.resource_id == b.resource_id;
    let involved =
        |user: &str| count(&|item| item.viewer.user_id == user || item.owner.user_id == user);
    if links.len() >= 4096
        || involved(viewer) >= 32
        || involved(owner) >= 64
        || count(&|item| item.project_id == b.project_id) >= 256
        || count(&resource) >= 64
        || count(&|item| resource(item) && item.viewer.user_id == *viewer) >= 4
    {
        return Err(ApiError::new(
            axum::http::StatusCode::TOO_MANY_REQUESTS,
            "connection_limit",
            "Too many live connections. Try again shortly.",
        ));
    }
    Ok(())
}

impl Relay {
    fn lock(&self) -> Result<MutexGuard<'_, Links>, ApiError> {
        self.links.lock().map_err(|_| ApiError::internal())
    }

    /// Says goodbye on every stream and returns once the last one has closed.
    pub(crate) async fn stop(&self) {
        self.stopping.send_replace(true);
        self.stopping.closed().await;
    }

    pub(crate) fn recheck(&self, tx: &Transaction<'_>) -> Result<(), ApiError> {
        self.lock()?.retain(|_, link| link.verify(tx).is_ok());
        Ok(())
    }

    pub(crate) fn offer(
        self: &Arc<Self>,
        tx: &Transaction<'_>,
        access: &Access,
        id: &str,
        kind: Kind,
        key: &str,
    ) -> Result<Grant, ApiError> {
        let viewer = keys::register(tx, access, key)?;
        let read = match kind {
            Kind::Share => access::share,
            Kind::Handoff => access::handoff,
        };
        let binding = read(tx, access, id, viewer)?;
        let introduction = access::introduction(tx, &binding.viewer, &binding.owner)?;
        let mut links = self.lock()?;
        capacity(&links, &binding)?;
        let connection_id = new_id();
        let ticket = secret::generate();
        let (worker, w) = oneshot::channel();
        let (viewer, v) = oneshot::channel();
        let (cancel, until) = oneshot::channel();
        links.insert(
            connection_id.clone(),
            Link {
                binding: binding.clone(),
                viewer_session: access.session_id.clone(),
                owner_session: None,
                worker_ticket: secret::generate(),
                viewer_ticket: ticket.clone(),
                worker: Some(worker),
                viewer: Some(viewer),
                _cancel: cancel,
            },
        );
        tokio::spawn(socket::pair(
            Arc::downgrade(self),
            kind,
            connection_id.clone(),
            w,
            v,
            until,
            self.stopping.subscribe(),
        ));
        Ok(Grant {
            connection_id,
            ticket,
            binding,
            introduction,
        })
    }

    /// Every stream the owner has not answered, even before the viewer connects. A viewer that
    /// first has to confirm the owner's key never pairs, and the owner needs to hear of it.
    pub(crate) fn pending(
        &self,
        tx: &Transaction<'_>,
        access: &Access,
        kind: Kind,
        id: &str,
        owner: Peer,
    ) -> Result<Vec<Grant>, ApiError> {
        let mut grants = Vec::new();
        for (connection_id, link) in self.lock()?.iter_mut() {
            let b = &link.binding;
            if b.kind == kind
                && b.project_id == access.project.id
                && b.resource_id == id
                && b.owner == owner
                && link.worker.is_some()
                && link.verify(tx).is_ok()
            {
                link.owner_session = access.session_id.clone();
                grants.push(Grant {
                    connection_id: connection_id.clone(),
                    ticket: link.worker_ticket.clone(),
                    binding: b.clone(),
                    introduction: access::introduction(tx, &b.owner, &b.viewer)?,
                });
            }
        }
        Ok(grants)
    }

    fn claim(&self, tx: &Transaction<'_>, token: &str) -> Result<Admission, ApiError> {
        let mut links = self.lock()?;
        let link = links
            .values_mut()
            .find(|l| l.worker_ticket == token || l.viewer_ticket == token)
            .ok_or_else(missing)?;
        link.verify(tx)?;
        let slot = if link.worker_ticket == token {
            &mut link.worker
        } else {
            &mut link.viewer
        };
        slot.take().ok_or_else(missing)
    }

    pub(crate) fn check(
        &self,
        tx: &Transaction<'_>,
        id: &str,
        share: &str,
    ) -> Result<Binding, ApiError> {
        let links = self.lock()?;
        let link = links.get(id).ok_or_else(missing)?;
        if link.binding.kind != Kind::Share
            || link.binding.resource_id != share
            || link.worker.is_some()
        {
            return Err(missing());
        }
        link.verify(tx)?;
        Ok(link.binding.clone())
    }
}
