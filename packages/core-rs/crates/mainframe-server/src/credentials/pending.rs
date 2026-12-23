//! Requests waiting for a person. They live in memory only: a value sent with
//! one must not touch the disk, and a restart that forgets them also makes
//! every signature made for them worthless.

use std::collections::HashMap;
use std::sync::Mutex;

use mainframe_automations::credentials::SecretValue;
use mainframe_types::sync::LockExt as _;
use serde::Serialize;

use super::change::{Change, CheckedFields};
use super::{Action, CredentialFailure};

const LIFETIME_MS: i64 = 10 * 60 * 1000;
/// How long a finished request still answers with why it ended.
const REMEMBERED_MS: i64 = 10 * 60 * 1000;
const MAX_WAITING: usize = 50;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingRequest {
    pub id: String,
    /// 32 random bytes in lowercase hex.
    pub nonce: String,
    /// Epoch milliseconds.
    pub created_at: i64,
    pub expires_at: i64,
    #[serde(flatten)]
    pub fields: CheckedFields,
}

struct Entry {
    request: PendingRequest,
    change: Change,
    held: Option<SecretValue>,
    used: bool,
}

/// A request taken out for its approval, which happens once.
pub(super) struct Taken {
    pub(super) change: Change,
    pub(super) held: Option<SecretValue>,
}

#[derive(Default)]
pub(super) struct PendingRequests(Mutex<HashMap<String, Entry>>);

impl PendingRequests {
    pub(super) fn add(
        &self,
        fields: CheckedFields,
        change: Change,
        held: Option<SecretValue>,
        now_ms: i64,
    ) -> Result<PendingRequest, CredentialFailure> {
        let mut entries = self.0.lock_recover();
        entries.retain(|_, entry| now_ms < entry.request.expires_at + REMEMBERED_MS);
        for entry in entries.values_mut() {
            if entry.request.expires_at <= now_ms {
                entry.held = None;
            }
        }
        if entries.values().filter(|e| e.waits(now_ms)).count() >= MAX_WAITING {
            return Err(CredentialFailure::TooManyRequests);
        }
        let mut nonce = [0u8; 32];
        rand::Rng::fill_bytes(&mut rand::rng(), &mut nonce);
        let request = PendingRequest {
            id: nanoid::nanoid!(),
            nonce: hex::encode(nonce),
            created_at: now_ms,
            expires_at: now_ms + LIFETIME_MS,
            fields,
        };
        let entry = Entry {
            request: request.clone(),
            change,
            held,
            used: false,
        };
        entries.insert(request.id.clone(), entry);
        Ok(request)
    }

    pub(super) fn list(&self, now_ms: i64) -> Vec<PendingRequest> {
        let entries = self.0.lock_recover();
        let mut waiting: Vec<_> = entries
            .values()
            .filter(|entry| entry.waits(now_ms))
            .map(|entry| entry.request.clone())
            .collect();
        waiting.sort_by(|a, b| (a.created_at, &a.id).cmp(&(b.created_at, &b.id)));
        waiting
    }

    pub(super) fn find(&self, id: &str, now_ms: i64) -> Result<PendingRequest, CredentialFailure> {
        let entries = self.0.lock_recover();
        let entry = entries.get(id).ok_or(CredentialFailure::RequestNotFound)?;
        entry.check(now_ms)?;
        Ok(entry.request.clone())
    }

    /// Ends the request; a second call finds it used.
    pub(super) fn take(&self, id: &str, now_ms: i64) -> Result<Taken, CredentialFailure> {
        let mut entries = self.0.lock_recover();
        let entry = entries
            .get_mut(id)
            .ok_or(CredentialFailure::RequestNotFound)?;
        entry.check(now_ms)?;
        entry.used = true;
        Ok(Taken {
            change: entry.change.clone(),
            held: entry.held.take(),
        })
    }
}

impl Entry {
    fn waits(&self, now_ms: i64) -> bool {
        self.check(now_ms).is_ok()
    }

    fn check(&self, now_ms: i64) -> Result<(), CredentialFailure> {
        if self.used {
            return Err(CredentialFailure::RequestUsed);
        }
        if now_ms >= self.request.expires_at {
            return Err(CredentialFailure::RequestExpired);
        }
        Ok(())
    }
}

impl PendingRequest {
    /// The id the request's credential has, or gets once it is created.
    pub(super) fn credential_id(&self) -> &str {
        self.fields.credential.as_ref().map_or("", |c| &c.id)
    }

    pub(super) fn stores_value(&self) -> bool {
        matches!(self.fields.action, Action::Create | Action::ReplaceValue)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::credentials::ValueSource;

    fn add(requests: &PendingRequests, now_ms: i64) -> Result<PendingRequest, CredentialFailure> {
        let fields = CheckedFields {
            action: Action::ReplaceKey,
            credential: None,
            value: ValueSource::None,
            grant: None,
            new_public_key: Some("key".into()),
        };
        let change = Change::ReplaceKey {
            public_key: "key".into(),
        };
        let held = Some(SecretValue::new("s3cret".into()));
        requests.add(fields, change, held, now_ms)
    }

    #[test]
    fn a_request_can_be_taken_once_and_not_after_it_expired() {
        let requests = PendingRequests::default();
        let first = add(&requests, 0).unwrap();
        let second = add(&requests, 0).unwrap();
        assert_ne!(first.nonce, second.nonce);
        assert_eq!(requests.list(0).len(), 2);

        assert!(requests.take(&first.id, 1).unwrap().held.is_some());
        let again = requests.take(&first.id, 2).map(|_| ()).unwrap_err();
        assert_eq!(again.code(), "request_used");
        let late = requests.take(&second.id, LIFETIME_MS).map(|_| ());
        assert_eq!(late.unwrap_err().code(), "request_expired");
        assert!(requests.list(LIFETIME_MS).is_empty());
        let unknown = requests.take("other", 0).map(|_| ()).unwrap_err();
        assert_eq!(unknown.code(), "request_not_found");
    }

    #[test]
    fn waiting_requests_are_bounded_and_expired_ones_make_room() {
        let requests = PendingRequests::default();
        for _ in 0..MAX_WAITING {
            add(&requests, 0).unwrap();
        }
        assert_eq!(add(&requests, 1).unwrap_err().code(), "too_many_requests");
        add(&requests, LIFETIME_MS).unwrap();
        let held = |r: &PendingRequests| {
            let entries = r.0.lock().unwrap();
            entries
                .values()
                .filter(|entry| entry.held.is_some())
                .count()
        };
        assert_eq!(held(&requests), 1, "an expired request forgets its value");
    }
}
