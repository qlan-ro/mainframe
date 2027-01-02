//! Requests waiting for a person. They live in memory only: a value sent with
//! one must not touch the disk, and a restart that forgets them also makes
//! every signature made for them worthless.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use mainframe_automations::credentials::SecretValue;
use mainframe_types::sync::LockExt as _;
use serde::Serialize;
use tokio::time::Instant;

use super::{Change, CheckedFields, CredentialFailure};

mod standing;

pub(crate) use standing::{Asked, Standing};

const LIFETIME_MS: i64 = 10 * 60 * 1000;
/// How long a finished request still answers with why it ended.
const REMEMBERED_MS: i64 = 10 * 60 * 1000;
/// A timer stands still while the computer sleeps, so an expiry is looked up on
/// the wall clock this often.
const CLOCK_CHECK: Duration = Duration::from_secs(5);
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
    decided: Option<Decision>,
    /// Its time is up, also when the clock was set back since.
    expired: bool,
    /// Calls that went back to their agent without an end. Each may be
    /// repeated once and then hears it.
    left: usize,
    /// A call already used the grant this request led to.
    spent: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Decision {
    Approved,
    Declined,
    /// It ended without a person: what it asks for, or who asks, is gone.
    Withdrawn,
}

/// A request taken out for its decision, which happens once.
pub(super) struct Taken {
    pub(super) change: Change,
    pub(super) held: Option<SecretValue>,
}

#[derive(Default)]
pub(super) struct PendingRequests {
    entries: Mutex<HashMap<String, Entry>>,
    stops: Mutex<HashMap<String, u64>>,
}

impl PendingRequests {
    /// The requests at `now_ms`: expired ones without their value, and old
    /// ones gone.
    fn current(&self, now_ms: i64) -> MutexGuard<'_, HashMap<String, Entry>> {
        let mut entries = self.entries.lock_recover();
        entries.retain(|_, entry| now_ms < entry.request.expires_at + REMEMBERED_MS);
        for entry in entries.values_mut() {
            if entry.request.expires_at <= now_ms {
                entry.held = None;
            }
        }
        entries
    }

    /// Ends `request` and forgets its value when it expires, even if nobody
    /// asks about requests any more, then calls `undecided` unless a person
    /// decided before. A clock set back does not prolong it.
    pub(super) fn on_expiry(
        self: &Arc<Self>,
        request: &PendingRequest,
        clock: impl Fn() -> i64 + Send + 'static,
        undecided: impl FnOnce() + Send + 'static,
    ) {
        let (requests, id) = (Arc::downgrade(self), request.id.clone());
        let expires_at = request.expires_at;
        let left = expires_at.saturating_sub(request.created_at);
        let left = Duration::from_millis(u64::try_from(left).unwrap_or_default());
        tokio::spawn(async move {
            let latest = Instant::now() + left;
            while clock() < expires_at && Instant::now() < latest {
                tokio::time::sleep_until(latest.min(Instant::now() + CLOCK_CHECK)).await;
            }
            let requests = requests.upgrade();
            if requests.is_some_and(|requests| requests.expire(&id, expires_at)) {
                undecided();
            }
        });
    }

    /// Whether the request ended without a decision.
    fn expire(&self, id: &str, expires_at: i64) -> bool {
        let mut entries = self.current(expires_at);
        let Some(entry) = entries.get_mut(id) else {
            return false;
        };
        entry.expired = true;
        entry.decided.is_none()
    }

    /// `stops` is set for an agent's call: one that outlived its agent adds
    /// nothing. [`Self::withdraw_chat`] counts first and then looks here.
    pub(super) fn add(
        &self,
        fields: CheckedFields,
        change: Change,
        held: Option<SecretValue>,
        stops: Option<u64>,
        now_ms: i64,
    ) -> Result<PendingRequest, CredentialFailure> {
        let mut entries = self.current(now_ms);
        let now_stopped = change.chat_id().map(|chat| self.stops(chat));
        if stops.is_some() && stops != now_stopped {
            return Err(CredentialFailure::InvalidGrant("the agent was stopped"));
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
            decided: None,
            expired: false,
            left: 0,
            spent: false,
        };
        entries.insert(request.id.clone(), entry);
        Ok(request)
    }

    pub(super) fn list(&self, now_ms: i64) -> Vec<PendingRequest> {
        let entries = self.current(now_ms);
        let mut waiting: Vec<_> = entries
            .values()
            .filter(|entry| entry.waits(now_ms))
            .map(|entry| entry.request.clone())
            .collect();
        waiting.sort_by(|a, b| (a.created_at, &a.id).cmp(&(b.created_at, &b.id)));
        waiting
    }

    pub(super) fn waiting_in(&self, chat_id: &str, now_ms: i64) -> usize {
        let asked_there =
            |entry: &&Entry| entry.waits(now_ms) && entry.change.chat_id() == Some(chat_id);
        self.current(now_ms).values().filter(asked_there).count()
    }

    pub(super) fn find(&self, id: &str, now_ms: i64) -> Result<PendingRequest, CredentialFailure> {
        let entries = self.current(now_ms);
        let entry = entries.get(id).ok_or(CredentialFailure::RequestNotFound)?;
        entry.check(now_ms)?;
        Ok(entry.request.clone())
    }

    /// Ends the request; a second call finds it used.
    pub(super) fn take(
        &self,
        id: &str,
        now_ms: i64,
        decision: Decision,
    ) -> Result<Taken, CredentialFailure> {
        let mut entries = self.current(now_ms);
        let entry = entries
            .get_mut(id)
            .ok_or(CredentialFailure::RequestNotFound)?;
        entry.check(now_ms)?;
        entry.decided = Some(decision);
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
        if self.decided.is_some() {
            return Err(CredentialFailure::RequestUsed);
        }
        if self.expired || now_ms >= self.request.expires_at {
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

    /// The chat whose agent waits for this request.
    pub(super) fn chat_id(&self) -> Option<&str> {
        self.fields.grant.as_ref()?.chat_id.as_deref()
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicI64, Ordering};

    use super::*;
    use crate::credentials::{Action, ValueSource};

    fn add(requests: &PendingRequests, now_ms: i64) -> Result<PendingRequest, CredentialFailure> {
        let fields = CheckedFields {
            worker_id: "worker".into(),
            action: Action::ReplaceKey,
            credential: None,
            value: ValueSource::None,
            value_from: None,
            storage: None,
            grant: None,
            new_public_key: Some("key".into()),
        };
        let change = Change::ReplaceKey {
            public_key: "key".into(),
        };
        let held = Some(SecretValue::new("s3cret".into()));
        requests.add(fields, change, held, None, now_ms)
    }

    #[test]
    fn a_request_can_be_taken_once_and_not_after_it_expired() {
        let requests = PendingRequests::default();
        let first = add(&requests, 0).unwrap();
        let second = add(&requests, 0).unwrap();
        assert_ne!(first.nonce, second.nonce);
        assert_eq!(requests.list(0).len(), 2);

        assert!(
            requests
                .take(&first.id, 1, Decision::Approved)
                .unwrap()
                .held
                .is_some()
        );
        let again = requests
            .take(&first.id, 2, Decision::Approved)
            .map(|_| ())
            .unwrap_err();
        assert_eq!(again.code(), "request_used");
        let late = requests
            .take(&second.id, LIFETIME_MS, Decision::Approved)
            .map(|_| ());
        assert_eq!(late.unwrap_err().code(), "request_expired");
        assert!(requests.list(LIFETIME_MS).is_empty());
        let unknown = requests
            .take("other", 0, Decision::Approved)
            .map(|_| ())
            .unwrap_err();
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
        assert_eq!(held(&requests), 1, "an expired request forgets its value");
    }

    fn held(requests: &PendingRequests) -> usize {
        let entries = requests.entries.lock().unwrap();
        entries.values().filter(|e| e.held.is_some()).count()
    }

    /// Lets the waiting task run before and after `time` went by.
    async fn pass(time: Duration) {
        tokio::task::yield_now().await;
        tokio::time::advance(time).await;
        tokio::task::yield_now().await;
    }

    #[tokio::test(start_paused = true)]
    async fn an_expired_value_is_forgotten_without_any_read() {
        let requests = Arc::new(PendingRequests::default());
        let asked = add(&requests, 0).unwrap();
        requests.on_expiry(&asked, || 0, || {});
        let lifetime = Duration::from_millis(LIFETIME_MS as u64);
        pass(lifetime - Duration::from_secs(1)).await;
        assert_eq!(held(&requests), 1);
        pass(Duration::from_secs(1)).await;
        assert_eq!(held(&requests), 0);
    }

    #[tokio::test(start_paused = true)]
    async fn a_value_that_expired_while_the_computer_slept_is_forgotten_soon() {
        let requests = Arc::new(PendingRequests::default());
        let asked = add(&requests, 0).unwrap();
        let clock = Arc::new(AtomicI64::new(0));
        let read = clock.clone();
        requests.on_expiry(&asked, move || read.load(Ordering::Relaxed), || {});
        pass(CLOCK_CHECK).await;
        assert_eq!(held(&requests), 1);
        clock.store(LIFETIME_MS, Ordering::Relaxed);
        pass(CLOCK_CHECK).await;
        assert_eq!(held(&requests), 0);
    }

    #[tokio::test(start_paused = true)]
    async fn only_a_request_nobody_decided_reports_its_expiry() {
        let requests = Arc::new(PendingRequests::default());
        let ended = Arc::new(Mutex::new(Vec::new()));
        for decided in [true, false] {
            let asked = add(&requests, 0).unwrap();
            let ended = ended.clone();
            requests.on_expiry(&asked, || 0, move || ended.lock().unwrap().push(decided));
            if decided {
                requests.take(&asked.id, 1, Decision::Declined).unwrap();
            }
        }
        assert_eq!(requests.list(1).len(), 1);
        pass(Duration::from_millis(LIFETIME_MS as u64)).await;
        assert_eq!(*ended.lock().unwrap(), [false]);
        assert!(
            requests.list(1).is_empty(),
            "a clock set back changes nothing"
        );
    }

    #[test]
    fn every_read_forgets_expired_values() {
        type Read = fn(&PendingRequests, &str);
        let reads: [Read; 3] = [
            |requests, _| drop(requests.list(LIFETIME_MS)),
            |requests, id| drop(requests.find(id, LIFETIME_MS)),
            |requests, id| drop(requests.take(id, LIFETIME_MS, Decision::Declined)),
        ];
        for read in reads {
            let requests = PendingRequests::default();
            let asked = add(&requests, 0).unwrap();
            add(&requests, 0).unwrap();
            assert_eq!(held(&requests), 2);
            read(&requests, &asked.id);
            assert_eq!(held(&requests), 0);
        }
    }
}
