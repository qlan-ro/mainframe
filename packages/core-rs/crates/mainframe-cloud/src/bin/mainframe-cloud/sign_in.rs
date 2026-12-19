use axum::extract::State;
use mainframe_cloud::{ApiError, ApiResult, Body, Data};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::identity::{Provider, unavailable};

#[derive(Deserialize)]
struct Device {
    device_code: String,
    user_code: String,
    verification_uri: String,
    interval: Option<u64>,
    expires_in: u64,
}

pub(crate) async fn start(State(provider): State<Provider>) -> ApiResult<Value> {
    let result = provider
        .form(&provider.device)
        .form(&[
            ("client_id", provider.client_id.as_str()),
            ("scope", "openid email profile"),
            ("audience", provider.audience.as_str()),
        ])
        .send()
        .await
        .map_err(|_| unavailable())?;
    if !result.status().is_success() {
        return Err(unavailable());
    }
    let device = result.json::<Device>().await.map_err(|_| unavailable())?;
    let url = reqwest::Url::parse(&device.verification_uri).map_err(|_| unavailable())?;
    if url.scheme() != "https" || url.host_str().is_none() {
        return Err(unavailable());
    }
    Ok(Data(json!({
      "deviceCode":device.device_code,"userCode":device.user_code,"verificationUri":device.verification_uri,
      "interval":device.interval.unwrap_or(5),"expiresIn":device.expires_in
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Poll {
    device_code: String,
}

#[derive(Deserialize)]
struct Grant {
    access_token: String,
    token_type: String,
    expires_in: u64,
}

pub(crate) async fn poll(
    State(provider): State<Provider>,
    Body(input): Body<Poll>,
) -> ApiResult<Value> {
    if input.device_code.is_empty() || input.device_code.len() > 4096 {
        return Err(ApiError::bad_request(
            "invalid_code",
            "Invalid sign-in code.",
        ));
    }
    let res = provider
        .form(&provider.token)
        .form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("device_code", input.device_code.as_str()),
        ])
        .send()
        .await
        .map_err(|_| unavailable())?;
    if res.status().is_success() {
        let grant = res.json::<Grant>().await.map_err(|_| unavailable())?;
        if !grant.token_type.eq_ignore_ascii_case("bearer")
            || grant.expires_in == 0
            || grant.access_token.is_empty()
        {
            return Err(unavailable());
        }
        return Ok(Data(
            json!({"accessToken":grant.access_token,"expiresIn":grant.expires_in}),
        ));
    }
    let error = res.json::<Value>().await.map_err(|_| unavailable())?;
    Err(match error.get("error").and_then(Value::as_str) {
        Some("authorization_pending") => {
            ApiError::bad_request("authorization_pending", "Waiting for sign-in.")
        }
        Some("slow_down") => ApiError::bad_request("slow_down", "Waiting for sign-in."),
        Some("expired_token") => {
            ApiError::bad_request("expired_token", "The sign-in code expired.")
        }
        Some("access_denied") => ApiError::bad_request("access_denied", "Sign-in declined."),
        _ => unavailable(),
    })
}
