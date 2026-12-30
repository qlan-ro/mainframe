//! The daemon's own queue credential: queued work outlives a member's ticket.

use std::path::Path;
use std::sync::Mutex;
use std::time::Instant;

use mainframe_runtime::fs::write_atomic;
use reqwest::Client;
use serde::Deserialize;

use crate::access::{Proof, Request, valid_ticket};
use crate::config::Config;

#[derive(Deserialize)]
struct Envelope {
    data: Credential,
}

#[derive(Deserialize)]
struct Credential {
    credential: String,
}

#[derive(Default)]
pub(crate) struct Enrollment(Mutex<Option<Instant>>);

impl Enrollment {
    /// Also runs again after Cloud refused the credential and the daemon removed it.
    pub(crate) fn ensure(&self, client: &Client, config: &Config, ticket: &Proof) {
        let Some(file) = config.queue_credential.clone() else {
            return;
        };
        if file.exists() || !self.due(config) {
            return;
        }
        let request = client
            .post(config.enroll_url.clone())
            .json(&Request::new(ticket, config));
        tokio::spawn(async move {
            if let Err(error) = store(request, &file).await {
                tracing::warn!(error, "no queue credential, so queued messages wait");
            }
        });
    }

    fn due(&self, config: &Config) -> bool {
        let Ok(mut last) = self.0.lock() else {
            return false;
        };
        let due = last.is_none_or(|at| at.elapsed() >= config.enroll_retry);
        if due {
            *last = Some(Instant::now());
        }
        due
    }
}

async fn store(request: reqwest::RequestBuilder, file: &Path) -> Result<(), String> {
    let response = request.send().await.map_err(|_| "Cloud is unreachable")?;
    if !response.status().is_success() {
        return Err(format!("Cloud answered {}", response.status().as_u16()));
    }
    let answer: Envelope = response.json().await.map_err(|_| "unexpected answer")?;
    let credential = answer.data.credential;
    if !valid_ticket(&credential) {
        return Err("unexpected answer".into());
    }
    write_atomic(file, credential.as_bytes(), true)
        .await
        .map_err(|error| error.to_string())
}
