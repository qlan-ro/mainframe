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

/// What Cloud is asked about.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Proof {
    /// Admits a new request, for as long as the ticket lives.
    Ticket(String),
    /// Keeps an admitted request open, for as long as the member's access lasts.
    Stream(String),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Request<'a> {
    #[serde(flatten)]
    proof: &'a Proof,
    project_id: &'a str,
    worker_id: &'a str,
    workspace_id: &'a str,
}

impl<'a> Request<'a> {
    pub(crate) fn new(proof: &'a Proof, config: &'a Config) -> Self {
        Self {
            proof,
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
    stream: Option<String>,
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
    pub(crate) fn enroll(self: &Arc<Self>, ticket: String) {
        self.enrollment
            .ensure(&self.client, &self.config, &Proof::Ticket(ticket));
    }

    /// Confirms a ticket and names what to ask about while its request stays open.
    pub(crate) async fn admit(&self, ticket: &str) -> Result<Proof, Denied> {
        if !valid_ticket(ticket) {
            return Err(Denied::Inactive);
        }
        let ticket = Proof::Ticket(ticket.to_owned());
        let stream = self.check(&ticket).await?;
        // A Cloud from before streams had names confirms only the ticket.
        Ok(stream.map_or(ticket, Proof::Stream))
    }

    async fn check(&self, proof: &Proof) -> Result<Option<String>, Denied> {
        let url = match proof {
            Proof::Ticket(_) => &self.config.check_url,
            Proof::Stream(_) => &self.config.stream_url,
        };
        let response = self
            .client
            .post(url.clone())
            .json(&Request::new(proof, &self.config))
            .send()
            .await
            .map_err(|_| Denied::Unavailable)?;
        if response.status() != StatusCode::OK {
            return Err(Denied::Unavailable);
        }
        let status: Envelope = response.json().await.map_err(|_| Denied::Unavailable)?;
        if !status.data.active {
            return Err(Denied::Inactive);
        }
        Ok(status.data.stream)
    }
}

/// Re-checks the access behind one stream for as long as it is open.
pub(crate) struct Guard {
    checker: Arc<Checker>,
    proof: Proof,
}

impl Guard {
    pub(crate) fn new(checker: Arc<Checker>, proof: Proof) -> Self {
        Self { checker, proof }
    }

    /// Resolves once a periodic check stops confirming access.
    pub(crate) async fn revoked(self) -> Denied {
        let mut every = tokio::time::interval(self.checker.config().recheck);
        every.tick().await;
        loop {
            every.tick().await;
            if let Err(denied) = self.checker.check(&self.proof).await {
                return denied;
            }
        }
    }
}
