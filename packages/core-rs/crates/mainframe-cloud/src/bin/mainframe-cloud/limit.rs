use crate::client_address::{Proxies, bucket};
use axum::{
    extract::{ConnectInfo, Request, State},
    http::{HeaderValue, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use mainframe_cloud::ApiError;
use std::{
    collections::HashMap,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::time::Instant;

const WINDOW: Duration = Duration::from_secs(60);
const CLIENTS: usize = 65_536;
/// Every new sign-in calls GitHub. An office behind one address still fits.
pub(crate) const STARTS: u32 = 60;
pub(crate) const POLLS: u32 = 1200;

/// The address that all limits of a request count against.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct ClientBucket(IpAddr);

pub(crate) fn refused(message: &str) -> ApiError {
    ApiError::new(StatusCode::TOO_MANY_REQUESTS, "rate_limited", message)
}

/// Counts requests per client address within one-minute windows.
#[derive(Clone)]
pub(crate) struct Limit {
    proxies: Proxies,
    most: u32,
    seen: Arc<Mutex<HashMap<IpAddr, (Instant, u32)>>>,
}

impl Limit {
    pub(crate) fn new(proxies: Proxies, most: u32) -> Self {
        Self {
            proxies,
            most,
            seen: Arc::default(),
        }
    }

    fn admit(&self, client: IpAddr) -> Result<bool, ApiError> {
        let now = Instant::now();
        let mut seen = self.seen.lock().map_err(|_| ApiError::internal())?;
        if seen.len() >= CLIENTS && !seen.contains_key(&client) {
            seen.retain(|_, (start, _)| now.duration_since(*start) < WINDOW);
            if seen.len() >= CLIENTS {
                return Ok(false);
            }
        }
        let (start, count) = seen.entry(client).or_insert((now, 0));
        if now.duration_since(*start) >= WINDOW {
            (*start, *count) = (now, 0);
        }
        *count = count.saturating_add(1);
        Ok(*count <= self.most)
    }
}

pub(crate) async fn per_client(
    State(limit): State<Limit>,
    mut request: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let peer = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED), |info| info.0.ip());
    let client = bucket(limit.proxies.client(peer, request.headers()));
    if limit.admit(client)? {
        request.extensions_mut().insert(ClientBucket(client));
        return Ok(next.run(request).await);
    }
    let mut response =
        refused("Too many sign-in requests from this network. Try again in a minute.")
            .into_response();
    response
        .headers_mut()
        .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
    Ok(response)
}
