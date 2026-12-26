//! A keychain and a worker in memory. The worker verifies a signature the way
//! the real one does, with bytes built from its own copy of the request.

use std::sync::{Arc, Mutex};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};

use super::canonical::approval_bytes;
use super::daemon::{Approval, Daemon};
use super::failure::Failure;
use super::keys::{key_id, KeyStore, Seed};
use super::known::{Entries, KnownWorkers, Records};
use super::view::Worker;
use super::wire::{RegisteredKey, Request, Rules, Status};

pub const PUBLIC_KEY: &str = "A6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=";
pub const NONCE: &str = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

/// The document's seed, `00 01 02 … 1f`.
pub fn documented_seed() -> Seed {
    Seed::new(std::array::from_fn(|i| i as u8))
}

#[derive(Default, Clone)]
pub struct FakeKeys {
    pub seed: Arc<Mutex<Option<[u8; 32]>>>,
    pub locked: bool,
}

impl FakeKeys {
    pub fn documented() -> Self {
        let keys = Self::default();
        keys.save(&documented_seed()).unwrap();
        keys
    }
}

impl KeyStore for FakeKeys {
    fn load(&self) -> Result<Option<Seed>, Failure> {
        if self.locked {
            return Err(Failure::Keychain);
        }
        Ok(self.seed.lock().unwrap().map(Seed::new))
    }

    fn save(&self, seed: &Seed) -> Result<(), Failure> {
        if self.locked {
            return Err(Failure::Keychain);
        }
        *self.seed.lock().unwrap() = Some(**seed);
        Ok(())
    }
}

/// Remembers workers for as long as the test runs.
#[derive(Default)]
struct FakeRecords(Mutex<Entries>);

impl Records for FakeRecords {
    fn load(&self) -> Result<Entries, Failure> {
        Ok(self.0.lock().unwrap().clone())
    }

    fn save(&self, entries: &Entries) -> Result<(), Failure> {
        *self.0.lock().unwrap() = entries.clone();
        Ok(())
    }
}

pub fn no_known_workers() -> KnownWorkers {
    KnownWorkers::new(Box::<FakeRecords>::default())
}

pub struct FakeDaemon {
    pub state: Mutex<State>,
}

pub struct State {
    pub worker_id: String,
    /// What it calls itself once it has a key.
    pub worker_id_with_key: Option<String>,
    pub public_key: Option<String>,
    pub request: Request,
    /// Why the request can no longer be fetched or approved.
    pub ended: Option<&'static str>,
    pub rules: Vec<Rules>,
    pub chat_title: Option<String>,
    /// What an approval is refused with, before its signature is checked.
    pub refuses: Option<&'static str>,
    /// Every signature that arrived, accepted or not.
    pub signatures: Vec<String>,
    pub approved_value: Option<Option<String>>,
}

impl FakeDaemon {
    pub fn new(request: Request) -> Arc<Self> {
        Arc::new(Self {
            state: Mutex::new(State {
                worker_id: "worker-1".into(),
                worker_id_with_key: None,
                public_key: Some(PUBLIC_KEY.into()),
                request,
                ended: None,
                rules: Vec::new(),
                chat_title: None,
                refuses: None,
                signatures: Vec::new(),
                approved_value: None,
            }),
        })
    }

    pub fn change(&self, change: impl FnOnce(&mut State)) {
        change(&mut self.state.lock().unwrap());
    }

    pub fn as_worker(self: &Arc<Self>) -> Worker {
        Worker {
            id: "local".into(),
            name: "This Mac".into(),
            host: None,
            daemon: self.clone(),
        }
    }

    pub fn paired_as(self: &Arc<Self>, id: &str) -> Worker {
        Worker {
            id: id.into(),
            name: id.into(),
            host: Some("studio.example.com".into()),
            daemon: self.clone(),
        }
    }

    pub fn signatures(&self) -> usize {
        self.state.lock().unwrap().signatures.len()
    }
}

fn refused(code: &str) -> Failure {
    Failure::Refused(code.into())
}

impl Daemon for FakeDaemon {
    fn status(&self) -> Result<Status, Failure> {
        let state = self.state.lock().unwrap();
        Ok(Status {
            worker_id: state.worker_id.clone(),
            signing_key: state.public_key.as_deref().map(|key| RegisteredKey {
                key_id: key_id(key).unwrap(),
            }),
        })
    }

    fn register_key(&self, public_key: &str) -> Result<Status, Failure> {
        self.change(|state| {
            state.public_key = Some(public_key.into());
            if let Some(id) = state.worker_id_with_key.take() {
                state.worker_id = id;
            }
        });
        self.status()
    }

    fn request(&self, _id: &str) -> Result<Request, Failure> {
        let state = self.state.lock().unwrap();
        match state.ended {
            Some(code) => Err(refused(code)),
            None => Ok(state.request.clone()),
        }
    }

    fn rules(&self) -> Result<Vec<Rules>, Failure> {
        Ok(self.state.lock().unwrap().rules.clone())
    }

    fn chat_title(&self, _chat_id: &str) -> Option<String> {
        self.state.lock().unwrap().chat_title.clone()
    }

    fn approve(&self, id: &str, approval: Approval<'_>) -> Result<(), Failure> {
        let mut state = self.state.lock().unwrap();
        state.signatures.push(approval.signature.clone());
        if let Some(code) = state.refuses.or(state.ended) {
            return Err(refused(code));
        }
        let key = state.public_key.clone().unwrap();
        assert_eq!(id, state.request.id);
        assert_eq!(Some(approval.key_id), key_id(&key));
        let raw: [u8; 32] = STANDARD.decode(key).unwrap().try_into().unwrap();
        let signature = STANDARD.decode(approval.signature).unwrap();
        let mut bytes = approval_bytes(&state.request, approval.value);
        if approval.every_session {
            bytes.extend_from_slice(b"every_session");
        }
        VerifyingKey::from_bytes(&raw)
            .unwrap()
            .verify(&bytes, &Signature::from_slice(&signature).unwrap())
            .map_err(|_| refused("signature_invalid"))?;
        state.approved_value = Some(approval.value.map(|v| v.expose().to_string()));
        state.ended = Some("request_used");
        Ok(())
    }

    fn decline(&self, _id: &str) -> Result<(), Failure> {
        let mut state = self.state.lock().unwrap();
        match state.ended.replace("request_used") {
            Some(code) => Err(refused(code)),
            None => Ok(()),
        }
    }
}

/// The document's first request: create "Büro API" with a value to be entered.
pub fn create_request() -> Request {
    serde_json::from_value(serde_json::json!({
        "id": "req-1",
        "nonce": NONCE,
        "createdAt": 1_766_000_000_000_i64,
        "expiresAt": 1_766_000_600_000_i64,
        "workerId": "worker-1",
        "action": "create",
        "credential": {
            "id": "cred-1",
            "name": "Büro API",
            "previousName": null,
            "purpose": "agent",
            "hosts": ["api.example.com", "files.example.com"],
            "access": "read_write"
        },
        "value": "with_approval",
        "valueFrom": null,
        "storage": "keychain",
        "grant": null,
        "newPublicKey": null
    }))
    .unwrap()
}

/// The document's first request with `change` merged over it.
pub fn request_with(change: serde_json::Value) -> Request {
    let mut request = serde_json::to_value(create_request()).unwrap();
    for (name, value) in change.as_object().unwrap() {
        request[name] = value.clone();
    }
    serde_json::from_value(request).unwrap()
}

pub fn grant_request() -> Request {
    request_with(serde_json::json!({
        "action": "grant",
        "value": "none",
        "storage": null,
        "grant": {
            "grantee": { "kind": "bot", "id": "bot-1" },
            "granteeName": "Finch",
            "projectId": "project-1",
            "projectName": "Website",
            "access": "read",
            "duration": "chat",
            "chatId": "chat-1",
            "delegated": true
        }
    }))
}
