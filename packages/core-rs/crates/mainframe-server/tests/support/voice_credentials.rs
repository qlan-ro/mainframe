//! A credential store in memory with a registered stand-in for the Mac app.
#![allow(dead_code, reason = "Each target uses a subset of these helpers")]

use std::path::Path;
use std::sync::Arc;

use aws_lc_rs::signature::{Ed25519KeyPair, KeyPair as _};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_automations::credentials::fake_keychain::FakeKeychain;
use mainframe_automations::credentials::{SecretValue, build_for_os};
use mainframe_db::DatabaseManager;
use mainframe_server::Db;
use mainframe_server::credentials::{CredentialService, approval_bytes};
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use tempfile::TempDir;

pub struct VoiceCredentials {
    pub service: Arc<CredentialService>,
    pub keychain: FakeKeychain,
    pub db: Db,
    app: Ed25519KeyPair,
    dir: TempDir,
}

impl VoiceCredentials {
    pub async fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::spawn(|| DatabaseManager::open(Path::new(":memory:"))).unwrap();
        let keychain = FakeKeychain::default();
        let store = build_for_os(dir.path(), Arc::new(keychain.clone()), "linux").await;
        let service = CredentialService::start(db.clone(), store, dir.path()).await;
        let app = Ed25519KeyPair::from_seed_unchecked(&[7; 32]).unwrap();
        let public_key = STANDARD.encode(app.public_key());
        service.register_key(&public_key).await.unwrap();
        Self {
            service,
            keychain,
            db,
            app,
            dir,
        }
    }

    pub fn dir(&self) -> &Path {
        self.dir.path()
    }

    /// The body the Mac app approves the request with this id with.
    pub fn approval(&self, id: &str, value: Option<&str>) -> Value {
        let request = self.service.request(id).unwrap();
        let secret = value.map(|value| SecretValue::new(value.into()));
        let signature = self
            .app
            .sign(&approval_bytes(&request, secret.as_ref(), false));
        let key_id = hex::encode(Sha256::digest(self.app.public_key()));
        let mut body = json!({ "keyId": key_id, "signature": STANDARD.encode(signature) });
        if let Some(value) = value {
            body["value"] = value.into();
        }
        body
    }
}

pub fn create_voice_key(host: &str) -> Value {
    json!({ "action": "create", "name": "OpenAI voice", "purpose": "voice", "hosts": [host],
            "access": "read_write" })
}
