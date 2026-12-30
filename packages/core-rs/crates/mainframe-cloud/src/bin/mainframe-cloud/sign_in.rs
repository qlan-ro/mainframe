use axum::{Extension, Router, extract::State, routing::post};
use mainframe_cloud::{ApiError, ApiResult, Body, CloudStore, Data, SessionGrant};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, MutexGuard},
    time::Duration,
};
use tokio::time::Instant;

use crate::{
    identity::{Provider, unavailable},
    limit::{ClientBucket, refused},
};

/// Covers the provider's two 10-second timeouts.
const BUSY: Duration = Duration::from_secs(25);
/// Holds more than a whole IPv6 /48 can fill, which is 256 clients.
const PENDING: usize = 16_384;
const PENDING_PER_CLIENT: usize = 60;
/// How long a finished sign-in may ask again for an answer that got lost.
const REPEAT: Duration = Duration::from_secs(60);

struct Challenge {
    client: ClientBucket,
    step: Step,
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

/// Starting and polling are separate routers, because their request limits differ.
pub(crate) fn routes<P: Provider>(store: CloudStore, provider: P) -> (Router, Router) {
    let login = Login {
        provider,
        store,
        pending: Arc::default(),
    };
    let starts = Router::new()
        .route("/v1/auth/device", post(start::<P>))
        .with_state(login.clone());
    let polls = Router::new()
        .route("/v1/auth/token", post(poll::<P>))
        .with_state(login);
    (starts, polls)
}

async fn start<P: Provider>(
    State(login): State<Login<P>>,
    Extension(client): Extension<ClientBucket>,
) -> ApiResult<Value> {
    drop(login.with_room(client)?);
    let device = login.provider.start().await?;
    let now = Instant::now();
    let interval = Duration::from_secs(device.interval);
    let mut pending = login.with_room(client)?;
    let handle = nanoid::nanoid!(43);
    pending.insert(
        handle.clone(),
        Challenge {
            client,
            step: Step::Exchange(device.code),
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

#[derive(Clone)]
enum Step {
    /// Holds the provider's device code.
    Exchange(String),
    /// Holds the provider's token.
    Profile(String),
    /// Holds the ID of the session that was created.
    Repeat(String),
}

impl<P: Provider> Login<P> {
    fn lock(&self) -> Result<MutexGuard<'_, HashMap<String, Challenge>>, ApiError> {
        self.pending.lock().map_err(|_| ApiError::internal())
    }

    /// Refuses a client that would exceed its own share or the total.
    fn with_room(
        &self,
        client: ClientBucket,
    ) -> Result<MutexGuard<'_, HashMap<String, Challenge>>, ApiError> {
        let now = Instant::now();
        let mut pending = self.lock()?;
        pending.retain(|_, challenge| challenge.expires > now);
        let unfinished = |c: &&Challenge| c.client == client && !matches!(c.step, Step::Repeat(_));
        let own = pending.values().filter(unfinished).count();
        if own >= PENDING_PER_CLIENT {
            return Err(refused(
                "Too many unfinished sign-ins from this network. Try again in a few minutes.",
            ));
        }
        if pending.len() >= PENDING {
            return Err(unavailable());
        }
        Ok(pending)
    }

    /// Keeps other polls waiting until this one settles or its deadline passes.
    fn claim(&self, handle: &str) -> Result<Step, ApiError> {
        let now = Instant::now();
        let mut pending = self.lock()?;
        pending.retain(|_, challenge| challenge.expires > now);
        let challenge = pending.get_mut(handle).ok_or_else(expired)?;
        if matches!(challenge.step, Step::Repeat(_)) {
            return Ok(challenge.step.clone());
        }
        if challenge.next > now {
            return Err(ApiError::bad_request(
                "authorization_pending",
                "Waiting for sign-in.",
            ));
        }
        challenge.next = now + BUSY;
        Ok(challenge.step.clone())
    }

    async fn exchange(self, handle: String, code: String) -> Result<String, ApiError> {
        match self.provider.exchange(&code).await {
            Ok(token) => self.keep(handle, token),
            Err(error) => Err(self.retry_or_end(&handle, error)),
        }
    }

    fn keep(&self, handle: String, token: String) -> Result<String, ApiError> {
        let expires = {
            let mut pending = self.lock()?;
            let challenge = pending.get_mut(&handle).ok_or_else(expired)?;
            challenge.step = Step::Profile(token.clone());
            challenge.expires
        };
        let pending = Arc::clone(&self.pending);
        tokio::spawn(async move {
            tokio::time::sleep_until(expires).await;
            if let Ok(mut pending) = pending.lock() {
                let now = Instant::now();
                pending.retain(|key, challenge| *key != handle || challenge.expires > now);
            }
        });
        Ok(token)
    }

    fn check_unexpired(&self, handle: &str) -> Result<(), ApiError> {
        match self.lock()?.get(handle) {
            Some(challenge) if challenge.expires > Instant::now() => Ok(()),
            _ => Err(expired()),
        }
    }

    fn retry_or_end(&self, handle: &str, error: ApiError) -> ApiError {
        let mut pending = match self.lock() {
            Ok(pending) => pending,
            Err(error) => return error,
        };
        let now = Instant::now();
        let Some(challenge) = pending.get_mut(handle).filter(|c| c.expires > now) else {
            return expired();
        };
        if matches!(error.code, "access_denied" | "expired_token") {
            pending.remove(handle);
            return error;
        }
        if error.code == "slow_down" {
            challenge.interval += Duration::from_secs(5);
        }
        challenge.next = now + challenge.interval;
        error
    }

    async fn finish(&self, handle: &str, token: &str) -> Result<SessionGrant, ApiError> {
        let member = self.provider.profile(token).await?;
        self.check_unexpired(handle)?;
        let grant = self.store.sign_in(member).await?;
        if let Some(challenge) = self.lock()?.get_mut(handle) {
            challenge.step = Step::Repeat(grant.session().to_owned());
            challenge.expires = Instant::now() + REPEAT;
        }
        Ok(grant)
    }

    async fn repeat(&self, handle: &str, session: String) -> Result<SessionGrant, ApiError> {
        let grant = self.store.repeat_sign_in(session).await?;
        if grant.is_none() {
            self.lock()?.remove(handle);
        }
        grant.ok_or_else(expired)
    }
}

async fn poll<P: Provider>(
    State(login): State<Login<P>>,
    Body(input): Body<Poll>,
) -> ApiResult<SessionGrant> {
    let handle = input.device_code;
    let token = match login.claim(&handle)? {
        Step::Repeat(session) => return login.repeat(&handle, session).await.map(Data),
        Step::Profile(token) => token,
        // GitHub issues the token once, so a dropped request must not cancel the exchange.
        Step::Exchange(code) => tokio::spawn(login.clone().exchange(handle.clone(), code))
            .await
            .map_err(|_| ApiError::internal())??,
    };
    let grant = login
        .finish(&handle, &token)
        .await
        .map_err(|error| login.retry_or_end(&handle, error))?;
    Ok(Data(grant))
}
