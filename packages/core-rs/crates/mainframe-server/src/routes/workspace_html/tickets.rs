use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use rand::Rng;
use tokio::time::Instant;

use super::{Caller, Request, paths::Target};
use crate::respond::ApiError;

#[derive(Default)]
pub(super) struct Grants(Mutex<HashMap<String, Grant>>);

struct Grant {
    id: String,
    expires: Instant,
    caller: Caller,
    request: Request,
    target: Target,
}

fn random<const N: usize>() -> String {
    let mut bytes = [0; N];
    rand::rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

fn busy() -> ApiError {
    ApiError::Unavailable("HTML preview service busy".into())
}

impl Grants {
    pub fn issue(
        &self,
        caller: Caller,
        request: Request,
        target: Target,
    ) -> Result<(String, String), ApiError> {
        let mut grants = self.0.lock().map_err(|_| busy())?;
        let now = Instant::now();
        grants.retain(|_, entry| entry.expires > now);
        if grants.len() >= 256 {
            return Err(busy());
        }
        let id = random::<16>();
        let ticket = random::<32>();
        grants.insert(
            ticket.clone(),
            Grant {
                id: id.clone(),
                expires: now + Duration::from_secs(60),
                caller,
                request,
                target,
            },
        );
        Ok((id, ticket))
    }

    pub fn consume(
        &self,
        id: &str,
        ticket: &str,
        caller: Caller,
    ) -> Result<(Request, Target), ApiError> {
        let mut grants = self.0.lock().map_err(|_| busy())?;
        let invalid = || ApiError::NotFound("Preview unavailable or expired".into());
        if ticket.len() != 43 || id.len() != 22 {
            return Err(invalid());
        }
        let entry = grants.get(ticket).ok_or_else(invalid)?;
        if entry.id != id || entry.expires <= Instant::now() || entry.caller != caller {
            return Err(invalid());
        }
        let grant = grants.remove(ticket).ok_or_else(invalid)?;
        Ok((grant.request, grant.target))
    }
}
