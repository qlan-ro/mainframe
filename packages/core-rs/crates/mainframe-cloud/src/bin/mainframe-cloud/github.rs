use crate::{
    github_failure::Call,
    identity::{Device, Provider},
};
use mainframe_cloud::{ApiError, VerifiedMember};
use reqwest::{Client, RequestBuilder, StatusCode, header};
use serde::Deserialize;
use std::time::Duration;

#[derive(Clone)]
pub(crate) struct Github {
    client: Client,
    client_id: String,
    login: String,
    profile: String,
}

impl Github {
    pub fn configured(id: String) -> Result<Self, Box<dyn std::error::Error>> {
        #[cfg(feature = "stub-sign-in")]
        if let Ok(base) = std::env::var("MAINFRAME_CLOUD_STUB_GITHUB") {
            return Self::loopback(&base, Duration::from_secs(10));
        }
        Self::new(
            id,
            "https://github.com".into(),
            "https://api.github.com/user".into(),
            Duration::from_secs(10),
        )
    }

    fn new(
        client_id: String,
        login: String,
        profile: String,
        timeout: Duration,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        let client = Client::builder()
            .user_agent("Mainframe-Cloud")
            .redirect(reqwest::redirect::Policy::none())
            .timeout(timeout)
            .build()?;
        Ok(Self {
            client,
            client_id,
            login,
            profile,
        })
    }

    #[cfg(any(test, feature = "stub-sign-in"))]
    pub(crate) fn loopback(
        base: &str,
        timeout: Duration,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        if !base.starts_with("http://127.0.0.1:") {
            return Err("A stub identity provider must be on this machine.".into());
        }
        Self::new(
            nanoid::nanoid!(),
            base.into(),
            format!("{base}/user"),
            timeout,
        )
    }

    fn post(&self, path: &str) -> RequestBuilder {
        self.client
            .post(format!("{}{path}", self.login))
            .header(header::ACCEPT, "application/json")
    }
}

#[derive(Deserialize)]
struct Profile {
    id: u64,
    login: String,
    name: Option<String>,
}

#[derive(Deserialize)]
struct Challenge {
    device_code: String,
    user_code: String,
    verification_uri: String,
    interval: Option<u64>,
    expires_in: u64,
}

#[derive(Deserialize)]
struct Token {
    error: Option<String>,
    access_token: Option<String>,
    token_type: Option<String>,
}

fn oauth_error(error: &str) -> ApiError {
    match error {
        "authorization_pending" => {
            ApiError::bad_request("authorization_pending", "Waiting for sign-in.")
        }
        "slow_down" => ApiError::bad_request("slow_down", "Waiting for sign-in."),
        "expired_token" | "incorrect_device_code" => {
            ApiError::bad_request("expired_token", "The sign-in code expired.")
        }
        "access_denied" => ApiError::bad_request("access_denied", "Sign-in declined."),
        _ => Call::AccessToken.unexpected(),
    }
}

impl Provider for Github {
    async fn start(&self) -> Result<Device, ApiError> {
        let response = self
            .post("/login/device/code")
            .form(&[("client_id", &self.client_id)])
            .send()
            .await
            .map_err(|error| Call::DeviceCode.failed(&error))?;
        if !response.status().is_success() {
            return Err(Call::DeviceCode.status(response.status()));
        }
        let c = response
            .json::<Challenge>()
            .await
            .map_err(|error| Call::DeviceCode.failed(&error))?;
        let interval = c.interval.unwrap_or(5);
        if c.verification_uri != "https://github.com/login/device"
            || c.device_code.is_empty()
            || c.user_code.trim().is_empty()
            || !(1..=3600).contains(&c.expires_in)
            || interval == 0
            || interval >= c.expires_in
        {
            return Err(Call::DeviceCode.unexpected());
        }
        Ok(Device {
            code: c.device_code,
            user_code: c.user_code,
            verification_uri: c.verification_uri,
            interval,
            expires_in: c.expires_in,
        })
    }

    async fn exchange(&self, code: &str) -> Result<String, ApiError> {
        let response = self
            .post("/login/oauth/access_token")
            .form(&[
                ("client_id", self.client_id.as_str()),
                ("device_code", code),
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ])
            .send()
            .await
            .map_err(|error| Call::AccessToken.failed(&error))?;
        let status = response.status();
        if !status.is_success() && status != StatusCode::BAD_REQUEST {
            return Err(Call::AccessToken.status(status));
        }
        let grant = response
            .json::<Token>()
            .await
            .map_err(|error| Call::AccessToken.failed(&error))?;
        if let Some(error) = grant.error {
            return Err(oauth_error(&error));
        }
        if !status.is_success() {
            return Err(Call::AccessToken.status(status));
        }
        if !grant
            .token_type
            .is_some_and(|s| s.eq_ignore_ascii_case("bearer"))
        {
            return Err(Call::AccessToken.unexpected());
        }
        grant
            .access_token
            .filter(|s| !s.is_empty())
            .ok_or_else(|| Call::AccessToken.unexpected())
    }

    async fn profile(&self, token: &str) -> Result<VerifiedMember, ApiError> {
        let res = self
            .client
            .get(&self.profile)
            .bearer_auth(token)
            .header(header::ACCEPT, "application/vnd.github+json")
            .send()
            .await
            .map_err(|error| Call::Profile.failed(&error))?;
        if !res.status().is_success() {
            return Err(Call::Profile.status(res.status()));
        }
        let user = res
            .json::<Profile>()
            .await
            .map_err(|error| Call::Profile.failed(&error))?;
        if user.id == 0 || user.login.trim().is_empty() {
            return Err(Call::Profile.unexpected());
        }
        Ok(VerifiedMember {
            subject: format!("github:{}", user.id),
            name: user
                .name
                .filter(|n| !n.trim().is_empty())
                .unwrap_or(user.login),
            session_id: None,
        })
    }
}
