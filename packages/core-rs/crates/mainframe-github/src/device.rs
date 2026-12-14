//! GitHub App device flow. Device flow needs no client secret, neither for the
//! token exchange nor for refresh: GitHub's refresh-token docs mark
//! `client_secret` "required unless the user access token was generated using
//! the device flow". That is why `GITHUB_APP_CLIENT_ID` is the only identifier
//! the binary ships, and why moving token generation off device flow would
//! make refresh need a secret.
//!
//! `poll_once` makes one request; the caller owns the polling interval.
//! `refresh` renews a token the flow issued.

use reqwest::StatusCode;
use serde::Deserialize;

use crate::rest::{REQUEST_TIMEOUT, client_builder};

/// The registered GitHub App's client ID. Public by design: it identifies the
/// app on GitHub's consent screen. Empty disables device flow, and the editor
/// offers only the pasted-token field.
pub const GITHUB_APP_CLIENT_ID: &str = "Iv23liJciR5mmjd0cFYE";

const DEVICE_CODE_URL: &str = "https://github.com/login/device/code";
/// Also the refresh-token endpoint.
const TOKEN_URL: &str = "https://github.com/login/oauth/access_token";
const DEVICE_GRANT_TYPE: &str = "urn:ietf:params:oauth:grant-type:device_code";

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct DeviceStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub interval: u64,
    pub expires_in: u64,
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum DeviceFlowError {
    #[error("GitHub connection isn't set up yet — no GitHub App client ID is configured")]
    NotConfigured,
    #[error("GitHub sign-in request failed: {0}")]
    Network(String),
    /// GitHub answered with an OAuth error, such as `device_flow_disabled`
    /// or `bad_refresh_token`; carries its description.
    #[error("GitHub refused the sign-in request: {0}")]
    Rejected(String),
    #[error("GitHub sign-in request failed: unexpected response ({0})")]
    UnexpectedResponse(String),
}

/// A user access token from a finished device flow or a refresh.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TokenGrant {
    pub access_token: String,
    /// Absent means the credential cannot be refreshed.
    pub refresh_token: Option<String>,
    /// Seconds until the token expires. GitHub App user tokens carry it;
    /// OAuth App tokens never expire and omit it.
    pub expires_in: Option<u64>,
}

impl TokenGrant {
    /// Epoch ms at which the token expires, saturating: the lifetime comes
    /// from the network, and an absurd one must not overflow.
    pub fn expires_at_ms(&self, now_ms: i64) -> Option<i64> {
        let secs = self.expires_in?;
        Some(
            i64::try_from(secs)
                .ok()
                .and_then(|secs| secs.checked_mul(1000))
                .and_then(|ms| now_ms.checked_add(ms))
                .unwrap_or(i64::MAX),
        )
    }
}

/// The outcome of one poll against the token endpoint.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PollOutcome {
    Connected(TokenGrant),
    /// The user hasn't entered the code yet; keep polling.
    Pending,
    /// Polling too fast. `interval` is GitHub's new interval in seconds,
    /// already raised; `None` when GitHub names none, and then RFC 8628 §3.5
    /// has the poller add 5 seconds to its current one.
    SlowDown {
        interval: Option<u64>,
    },
    /// The device code expired; start over.
    Expired,
    /// The user cancelled.
    Denied,
    /// Any other OAuth error, by its description or else its code.
    Other(String),
}

pub struct GithubDeviceFlow {
    client: reqwest::Client,
    device_code_url: String,
    token_url: String,
    client_id: &'static str,
}

impl GithubDeviceFlow {
    pub fn new() -> Result<Self, DeviceFlowError> {
        Self::with_urls(DEVICE_CODE_URL, TOKEN_URL, GITHUB_APP_CLIENT_ID)
    }

    pub fn with_urls(
        device_code_url: impl Into<String>,
        token_url: impl Into<String>,
        client_id: &'static str,
    ) -> Result<Self, DeviceFlowError> {
        let client = client_builder().build().map_err(network)?;
        Ok(Self {
            client,
            device_code_url: device_code_url.into(),
            token_url: token_url.into(),
            client_id,
        })
    }

    pub async fn start(&self) -> Result<DeviceStart, DeviceFlowError> {
        let (status, body) = self
            .post(&self.device_code_url, &[("client_id", self.client_id)])
            .await?;
        // RFC 8628 §3.2: the device authorization endpoint reports errors in
        // the RFC 6749 §5.2 shape.
        if let Ok(rejection) = serde_json::from_str::<OAuthError>(&body) {
            return Err(DeviceFlowError::Rejected(rejection.message()));
        }
        serde_json::from_str(&body).map_err(|err| unexpected(status, &err))
    }

    pub async fn poll_once(&self, device_code: &str) -> Result<PollOutcome, DeviceFlowError> {
        let body = self
            .token_request(&[
                ("device_code", device_code),
                ("grant_type", DEVICE_GRANT_TYPE),
            ])
            .await?;
        Ok(body.into_outcome())
    }

    /// Exchanges a refresh token for a new grant. GitHub revokes the old
    /// refresh token once it issues a new one, so callers must persist the
    /// result before refreshing again.
    pub async fn refresh(&self, refresh_token: &str) -> Result<TokenGrant, DeviceFlowError> {
        let body = self
            .token_request(&[
                ("grant_type", "refresh_token"),
                ("refresh_token", refresh_token),
            ])
            .await?;
        body.into_grant().map_err(|(error, _)| match error {
            Some(error) => DeviceFlowError::Rejected(error.message()),
            None => DeviceFlowError::UnexpectedResponse("no access token".to_string()),
        })
    }

    async fn token_request(&self, form: &[(&str, &str)]) -> Result<TokenBody, DeviceFlowError> {
        let mut fields = vec![("client_id", self.client_id)];
        fields.extend_from_slice(form);
        let (status, body) = self.post(&self.token_url, &fields).await?;
        serde_json::from_str(&body).map_err(|err| unexpected(status, &err))
    }

    async fn post(
        &self,
        url: &str,
        form: &[(&str, &str)],
    ) -> Result<(StatusCode, String), DeviceFlowError> {
        if self.client_id.is_empty() {
            return Err(DeviceFlowError::NotConfigured);
        }
        let response = self
            .client
            .post(url)
            .header("Accept", "application/json")
            .timeout(REQUEST_TIMEOUT)
            .form(form)
            .send()
            .await
            .map_err(network)?;
        let status = response.status();
        let body = response.text().await.map_err(network)?;
        Ok((status, body))
    }
}

fn network(err: reqwest::Error) -> DeviceFlowError {
    DeviceFlowError::Network(err.to_string())
}

/// Names the status and where decoding failed. Never quotes the body or the
/// decode error's text, which repeats the offending value and can carry a
/// device code or an access token.
fn unexpected(status: StatusCode, err: &serde_json::Error) -> DeviceFlowError {
    DeviceFlowError::UnexpectedResponse(format!(
        "HTTP {}: {:?} error at line {} column {}",
        status.as_u16(),
        err.classify(),
        err.line(),
        err.column()
    ))
}

#[derive(Deserialize)]
struct OAuthError {
    error: String,
    error_description: Option<String>,
}

impl OAuthError {
    fn message(self) -> String {
        self.error_description.unwrap_or(self.error)
    }
}

/// A token-endpoint answer. GitHub sends a grant and an OAuth error alike
/// with HTTP 200; `slow_down` also carries the new `interval`.
#[derive(Deserialize)]
struct TokenBody {
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
    error: Option<String>,
    error_description: Option<String>,
    interval: Option<u64>,
}

type TokenRefusal = (Option<OAuthError>, Option<u64>);

impl TokenBody {
    /// The grant, or the OAuth error with `slow_down`'s interval.
    fn into_grant(self) -> Result<TokenGrant, TokenRefusal> {
        match self.access_token {
            Some(access_token) => Ok(TokenGrant {
                access_token,
                refresh_token: self.refresh_token,
                expires_in: self.expires_in,
            }),
            None => {
                let error = self.error.map(|error| OAuthError {
                    error,
                    error_description: self.error_description,
                });
                Err((error, self.interval))
            }
        }
    }

    fn into_outcome(self) -> PollOutcome {
        let (error, interval) = match self.into_grant() {
            Ok(grant) => return PollOutcome::Connected(grant),
            Err(refusal) => refusal,
        };
        let Some(error) = error else {
            return PollOutcome::Other("unknown response".to_string());
        };
        match error.error.as_str() {
            "authorization_pending" => PollOutcome::Pending,
            "slow_down" => PollOutcome::SlowDown { interval },
            "expired_token" => PollOutcome::Expired,
            "access_denied" => PollOutcome::Denied,
            _ => PollOutcome::Other(error.message()),
        }
    }
}

#[cfg(test)]
#[path = "device_tests.rs"]
mod tests;
