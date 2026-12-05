//! HTTP client for the subcommands that talk to an already running daemon.

use std::time::Duration;

use reqwest::{RequestBuilder, Response};
use serde::Deserialize;
use serde::de::DeserializeOwned;

use super::CliError;

/// A daemon on loopback answers in milliseconds. The deadline keeps `status`
/// and `pair` from hanging on a daemon that accepts connections but is wedged.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);

/// The `GET /health` fields the CLI prints.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Health {
    pub status: String,
    pub version: String,
    pub tunnel_url: Option<String>,
}

/// The `{ success, data, error }` envelope of the `/api` routes.
#[derive(Deserialize)]
struct Envelope<T> {
    #[serde(default)]
    success: bool,
    data: Option<T>,
    error: Option<String>,
}

pub(super) struct DaemonClient {
    http: reqwest::Client,
    base_url: String,
}

impl DaemonClient {
    pub(super) fn new(port: u16) -> Result<Self, CliError> {
        Self::with_base_url(format!("http://127.0.0.1:{port}"))
    }

    pub(super) fn with_base_url(base_url: String) -> Result<Self, CliError> {
        let http = mainframe_runtime::http::builder()
            .timeout(REQUEST_TIMEOUT)
            .build()
            .map_err(CliError::HttpClient)?;
        Ok(Self { http, base_url })
    }

    /// `GET /health`, which is bare JSON rather than an envelope.
    pub(super) async fn health(&self) -> Result<Health, CliError> {
        let response = self.send(self.http.get(self.url("/health"))).await?;
        let failed = |message: String| CliError::Daemon {
            action: "Health check",
            message,
        };
        if !response.status().is_success() {
            return Err(failed(response.status().to_string()));
        }
        response.json().await.map_err(|err| failed(err.to_string()))
    }

    pub(super) fn get(&self, path: &str) -> RequestBuilder {
        self.http.get(self.url(path))
    }

    pub(super) fn post(&self, path: &str) -> RequestBuilder {
        self.http.post(self.url(path))
    }

    /// Sends an `/api` request and unwraps the envelope's `data`. `action`
    /// names the request in the error the user sees.
    pub(super) async fn api<T: DeserializeOwned>(
        &self,
        action: &'static str,
        request: RequestBuilder,
    ) -> Result<T, CliError> {
        let response = self.send(request).await?;
        let status = response.status();
        let failed = |message: String| CliError::Daemon { action, message };
        let envelope = match response.json::<Envelope<T>>().await {
            // The deadline covers the body too; a stall there is the same
            // "no answer" as one before the headers.
            Err(err) if err.is_timeout() => return Err(self.unreachable()),
            result => result,
        };
        if !status.is_success() {
            let error = envelope.ok().and_then(|envelope| envelope.error);
            return Err(failed(error.unwrap_or_else(|| status.to_string())));
        }
        let envelope = envelope.map_err(|err| failed(format!("malformed response: {err}")))?;
        if !envelope.success {
            let error = envelope
                .error
                .unwrap_or_else(|| "request failed".to_string());
            return Err(failed(error));
        }
        envelope
            .data
            .ok_or_else(|| failed("malformed response: no data".to_string()))
    }

    async fn send(&self, request: RequestBuilder) -> Result<Response, CliError> {
        request.send().await.map_err(|_| self.unreachable())
    }

    fn unreachable(&self) -> CliError {
        CliError::Unreachable {
            base_url: self.base_url.clone(),
        }
    }

    fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base_url)
    }
}

#[cfg(test)]
#[path = "daemon_client_tests.rs"]
mod tests;
