use std::sync::Arc;
use std::time::Duration;

use reqwest::{Client, StatusCode, redirect};
use serde::{Deserialize, Serialize};

use crate::config::Config;

const CHECK_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_TICKET: usize = 256;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Denied {
    Inactive,
    Unavailable,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Request<'a> {
    ticket: &'a str,
    project_id: &'a str,
    worker_id: &'a str,
    workspace_id: &'a str,
}

#[derive(Deserialize)]
struct Envelope {
    data: Status,
}

#[derive(Deserialize)]
struct Status {
    active: bool,
}

pub(crate) struct Checker {
    client: Client,
    config: Config,
}

pub(crate) fn valid_ticket(ticket: &str) -> bool {
    !ticket.is_empty()
        && ticket.len() <= MAX_TICKET
        && ticket
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

impl Checker {
    pub(crate) fn new(config: Config) -> Result<Self, reqwest::Error> {
        let client = Client::builder()
            .redirect(redirect::Policy::none())
            .timeout(CHECK_TIMEOUT)
            .build()?;
        Ok(Self { client, config })
    }

    pub(crate) fn config(&self) -> &Config {
        &self.config
    }

    pub(crate) async fn check(&self, ticket: &str) -> Result<(), Denied> {
        if !valid_ticket(ticket) {
            return Err(Denied::Inactive);
        }
        let body = Request {
            ticket,
            project_id: &self.config.project,
            worker_id: &self.config.worker,
            workspace_id: &self.config.workspace,
        };
        let response = self
            .client
            .post(self.config.check_url.clone())
            .json(&body)
            .send()
            .await
            .map_err(|_| Denied::Unavailable)?;
        if response.status() != StatusCode::OK {
            return Err(Denied::Unavailable);
        }
        let status: Envelope = response.json().await.map_err(|_| Denied::Unavailable)?;
        status.data.active.then_some(()).ok_or(Denied::Inactive)
    }
}

/// Holds a ticket for the life of one stream and re-checks it periodically.
pub(crate) struct Guard {
    checker: Arc<Checker>,
    ticket: String,
}

impl Guard {
    pub(crate) fn new(checker: Arc<Checker>, ticket: String) -> Self {
        Self { checker, ticket }
    }

    /// Resolves once a periodic check stops confirming access.
    pub(crate) async fn revoked(self) {
        let mut every = tokio::time::interval(self.checker.config().recheck);
        every.tick().await;
        loop {
            every.tick().await;
            if self.checker.check(&self.ticket).await.is_err() {
                return;
            }
        }
    }
}
