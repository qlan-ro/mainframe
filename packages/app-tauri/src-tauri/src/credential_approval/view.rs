//! What the window shows of a request.

use serde::Serialize;

use super::daemon::Daemon;
use super::failure::Failure;
use super::keys;
use super::text;
use super::wire::{Action, Request, Rules};
use super::workers::SSH;

/// A worker as this Mac knows it. `host` is empty for this Mac itself.
#[derive(Clone)]
pub struct Worker {
    /// The id the main window uses for it.
    pub id: String,
    pub name: String,
    pub host: Option<String>,
    pub daemon: std::sync::Arc<dyn Daemon>,
}

impl Worker {
    /// A name can mean one computer to SSH and another one on the web.
    pub fn address(&self) -> Option<String> {
        let over = if self.id.starts_with(SSH) {
            SSH
        } else {
            "https:"
        };
        self.host.as_ref().map(|host| format!("{over}{host}"))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WorkerName {
    pub name: String,
    pub host: Option<String>,
}

/// Everything the window shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub worker: WorkerName,
    pub request: Request,
    /// The rules in force, for a request that changes them.
    pub before: Option<Rules>,
    /// Not signed and not checked by anyone.
    pub chat_title: Option<String>,
    pub new_key_id: Option<String>,
}

impl View {
    /// Adds what the request leaves out: the rules in force and the chat's title.
    pub fn of(worker: &Worker, request: Request) -> Result<Self, Failure> {
        let daemon = worker.daemon.as_ref();
        let before = match (&request.action, &request.credential) {
            (Action::ChangeRules, Some(credential)) => {
                let rules = daemon.rules()?.into_iter().find(|r| r.id == credential.id);
                let rules = rules.ok_or(Failure::Changed)?;
                if !rules.hosts.iter().all(|host| text::is_host(host)) {
                    return Err(Failure::NotShowable);
                }
                Some(rules)
            }
            _ => None,
        };
        let chat = request.grant.as_ref().and_then(|g| g.chat_id.as_deref());
        let new_key = request.new_public_key.as_deref();
        Ok(Self {
            worker: WorkerName {
                name: text::seen(&worker.name).unwrap_or_else(|| worker.id.clone()),
                host: worker.host.clone(),
            },
            before,
            chat_title: chat
                .and_then(|id| daemon.chat_title(id))
                .and_then(|t| text::seen(&t)),
            new_key_id: new_key
                .map(|key| keys::key_id(key).ok_or(Failure::NotShowable))
                .transpose()?,
            request,
        })
    }
}
