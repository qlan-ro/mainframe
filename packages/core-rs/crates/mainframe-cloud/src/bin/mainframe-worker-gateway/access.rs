use std::sync::Arc;
use std::time::Duration;

use reqwest::{Client, StatusCode, redirect};
use serde::{Deserialize, Serialize};

use crate::config::Config;
use crate::queue::Enrollment;

const CHECK_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_TICKET: usize = 256;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Denied {
    Inactive,
    Unavailable,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Request<'a> {
    ticket: &'a str,
    project_id: &'a str,
    worker_id: &'a str,
    workspace_id: &'a str,
}

impl<'a> Request<'a> {
    pub(crate) fn new(ticket: &'a str, config: &'a Config) -> Self {
        Self {
            ticket,
            project_id: &config.project,
            worker_id: &config.worker,
            workspace_id: &config.workspace,
        }
    }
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
    enrollment: Enrollment,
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
        Ok(Self {
            client,
            config,
            enrollment: Enrollment::default(),
        })
    }

    pub(crate) fn config(&self) -> &Config {
        &self.config
    }

    /// Call with a ticket that was just confirmed.
    pub(crate) fn enroll(self: &Arc<Self>, ticket: &str) {
        self.enrollment.ensure(&self.client, &self.config, ticket);
    }

    pub(crate) async fn check(&self, ticket: &str) -> Result<(), Denied> {
        if !valid_ticket(ticket) {
            return Err(Denied::Inactive);
        }
        let body = Request::new(ticket, &self.config);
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
