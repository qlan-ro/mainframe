use axum::{
    extract::{Request, State},
    http::{StatusCode, header},
    middleware::Next,
    response::Response,
};
use mainframe_cloud::{ApiError, VerifiedMember};
use reqwest::{Client, Url};
use serde::Deserialize;
use std::{env, time::Duration};

#[derive(Clone)]
pub(crate) struct Provider {
    pub client: Client,
    pub issuer: Url,
    pub client_id: String,
    pub audience: String,
    pub device: Url,
    pub token: Url,
    pub introspect: Url,
    pub secret: String,
}

fn endpoint(key: &str) -> Result<Url, Box<dyn std::error::Error>> {
    let url = Url::parse(&env::var(key)?)?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err(format!("Invalid provider address in {key}").into());
    }
    Ok(url)
}

impl Provider {
    pub fn configured() -> Result<Self, Box<dyn std::error::Error>> {
        let provider = Self {
            client: Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(10))
                .build()?,
            issuer: endpoint("MAINFRAME_CLOUD_ISSUER")?,
            device: endpoint("MAINFRAME_CLOUD_DEVICE_URL")?,
            token: endpoint("MAINFRAME_CLOUD_TOKEN_URL")?,
            introspect: endpoint("MAINFRAME_CLOUD_INTROSPECT_URL")?,
            client_id: env::var("MAINFRAME_CLOUD_CLIENT_ID")?,
            audience: env::var("MAINFRAME_CLOUD_AUDIENCE")?,
            secret: env::var("MAINFRAME_CLOUD_CLIENT_SECRET")?,
        };
        if provider.client_id.is_empty()
            || provider.secret.is_empty()
            || provider.audience.is_empty()
        {
            return Err("Missing Mainframe Cloud identity configuration".into());
        }
        Ok(provider)
    }
    pub fn form(&self, url: &Url) -> reqwest::RequestBuilder {
        self.client
            .post(url.clone())
            .basic_auth(&self.client_id, Some(&self.secret))
    }
}

pub(crate) fn unavailable() -> ApiError {
    ApiError::new(
        StatusCode::SERVICE_UNAVAILABLE,
        "identity_unavailable",
        "Can’t reach the identity provider. Try again.",
    )
}

#[derive(Deserialize)]
struct Identity {
    active: bool,
    iss: String,
    sub: String,
    aud: serde_json::Value,
    client_id: String,
    exp: i64,
    email: String,
    email_verified: bool,
    #[serde(default)]
    name: String,
}

impl Identity {
    fn verified(self, provider: &Provider) -> Result<VerifiedMember, ApiError> {
        let audience = self.aud == provider.audience
            || self
                .aud
                .as_array()
                .is_some_and(|ids| ids.iter().any(|id| id == &provider.audience));
        if !self.active
            || !self.email_verified
            || self.sub.trim().is_empty()
            || self.email.trim().is_empty()
            || self.exp <= chrono::Utc::now().timestamp()
            || self.client_id != provider.client_id
            || !audience
            || self.iss != provider.issuer.as_str()
        {
            return Err(ApiError::unauthenticated());
        }
        Ok(VerifiedMember {
            subject: format!("{}#{}", self.iss, self.sub),
            email: self.email,
            name: self.name,
        })
    }
}

pub(crate) async fn authenticate(
    State(provider): State<Provider>,
    mut req: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let auth = req
        .headers_mut()
        .remove(header::AUTHORIZATION)
        .ok_or_else(ApiError::unauthenticated)?;
    let token = auth
        .to_str()
        .ok()
        .and_then(|v| v.strip_prefix("Bearer "))
        .filter(|v| !v.is_empty() && v.len() <= 8192)
        .ok_or_else(ApiError::unauthenticated)?;
    let response = provider
        .form(&provider.introspect)
        .form(&[("token", token)])
        .send()
        .await
        .map_err(|_| unavailable())?;
    if !response.status().is_success() {
        return Err(unavailable());
    }
    let member = response
        .json::<Identity>()
        .await
        .map_err(|_| ApiError::unauthenticated())?
        .verified(&provider)?;
    req.extensions_mut().insert(member);
    Ok(next.run(req).await)
}
