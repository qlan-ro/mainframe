use axum::{Router, extract::State, routing::post};
use mainframe_cloud::{ApiError, ApiResult, Body, CloudStore, Data, SessionGrant};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::time::Instant;

use crate::identity::{Provider, unavailable};

struct Challenge {
    code: String,
    expires: Instant,
    interval: Duration,
    next: Instant,
}

#[derive(Clone)]
struct Login<P> {
    provider: P,
    store: CloudStore,
    pending: Arc<Mutex<HashMap<String, Challenge>>>,
}

pub(crate) fn routes<P: Provider>(store: CloudStore, provider: P) -> Router {
    Router::new()
        .route("/v1/auth/device", post(start::<P>))
        .route("/v1/auth/token", post(poll::<P>))
        .with_state(Login {
            provider,
            store,
            pending: Arc::default(),
        })
}

async fn start<P: Provider>(State(login): State<Login<P>>) -> ApiResult<Value> {
    let device = login.provider.start().await?;
    let now = Instant::now();
    let interval = Duration::from_secs(device.interval);
    let mut pending = login.pending.lock().map_err(|_| ApiError::internal())?;
    pending.retain(|_, challenge| challenge.expires > now);
    if pending.len() >= 4096 {
        return Err(unavailable());
    }
    let handle = nanoid::nanoid!(43);
    pending.insert(
        handle.clone(),
        Challenge {
            code: device.code,
            interval,
            next: now + interval,
            expires: now + Duration::from_secs(device.expires_in),
        },
    );
    Ok(Data(json!({
        "deviceCode":handle,"userCode":device.user_code,"verificationUri":device.verification_uri,
        "interval":device.interval,"expiresIn":device.expires_in
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Poll {
    device_code: String,
}

fn expired() -> ApiError {
    ApiError::bad_request("expired_token", "The sign-in code expired.")
}

async fn poll<P: Provider>(
    State(login): State<Login<P>>,
    Body(input): Body<Poll>,
) -> ApiResult<SessionGrant> {
    let handle = input.device_code;
    let mut challenge = {
        let mut pending = login.pending.lock().map_err(|_| ApiError::internal())?;
        let challenge = pending.get(&handle).ok_or_else(expired)?;
        if challenge.expires <= Instant::now() {
            return Err(expired());
        }
        if challenge.next > Instant::now() {
            return Err(ApiError::bad_request(
                "authorization_pending",
                "Waiting for sign-in.",
            ));
        }
        pending.remove(&handle).ok_or_else(expired)?
    };
    let result = login.provider.poll(&challenge.code).await;
    if challenge.expires <= Instant::now() {
        return Err(expired());
    }
    match result {
        Ok(member) => login.store.sign_in(member).await.map(Data),
        Err(error) => {
            if matches!(
                error.code,
                "authorization_pending" | "slow_down" | "identity_unavailable"
            ) {
                if error.code == "slow_down" {
                    challenge.interval += Duration::from_secs(5);
                }
                challenge.next = Instant::now() + challenge.interval;
                login
                    .pending
                    .lock()
                    .map_err(|_| ApiError::internal())?
                    .insert(handle, challenge);
            }
            Err(error)
        }
    }
}
