//! A credential service over a real database and a fake keychain, with a
//! stand-in for the Mac app's signing key.

use std::path::Path;
use std::sync::Arc;

use aws_lc_rs::signature::{Ed25519KeyPair, KeyPair as _};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_automations::credentials::fake_keychain::FakeKeychain;
use mainframe_automations::credentials::{KeychainState, SecretValue, build_for_os};
use mainframe_db::{BotCreate, DatabaseManager};
use mainframe_orchestration::errors::PortError;
use mainframe_orchestration::ports::{self, CredentialCall, CredentialUse as _};
use mainframe_types::chat::NewChat;
use mainframe_types::credential::{CredentialAccess, CredentialPurpose, Grantee, GranteeKind};
use mainframe_types::project_bots::NewProjectBot;
use tempfile::TempDir;

use super::{
    Applied, Approval, Change, CredentialFailure, CredentialService, PendingRequest, SentValue,
    approval_bytes, canonical,
};
use crate::db::Db;
use crate::orchestration_deps::DaemonCredentialUse;

pub(crate) const SECRET: &str = "sk-s3cret-value-0123456789";
pub(crate) const HOST: &str = "api.example.com";

pub(crate) struct Signer(Ed25519KeyPair);

impl Signer {
    pub(crate) fn new(seed: [u8; 32]) -> Self {
        Self(Ed25519KeyPair::from_seed_unchecked(&seed).unwrap())
    }

    pub(crate) fn public_key(&self) -> String {
        STANDARD.encode(self.0.public_key())
    }

    pub(crate) fn sign(&self, request: &PendingRequest, value: Option<&str>) -> Approval {
        self.sign_scope(request, value, false)
    }

    pub(crate) fn sign_scope(
        &self,
        request: &PendingRequest,
        value: Option<&str>,
        every_session: bool,
    ) -> Approval {
        let value = value.map(|value| SecretValue::new(value.into()));
        let bytes = approval_bytes(request, value.as_ref(), every_session);
        let signature = self.0.sign(&bytes);
        Approval {
            every_session,
            key_id: Some(canonical::key_id(&self.public_key()).unwrap()),
            signature: Some(STANDARD.encode(signature)),
            value,
        }
    }
}

pub(crate) struct World {
    pub(crate) service: Arc<CredentialService>,
    pub(crate) keychain: FakeKeychain,
    pub(crate) db: Db,
    pub(crate) app: Signer,
    pub(crate) project: String,
    /// The coordinator and its conversation.
    pub(crate) coordinator: (String, String),
    /// A specialist and its conversation.
    pub(crate) finch: (String, String),
    /// An ordinary chat of the project.
    pub(crate) chat: String,
    pub(crate) dir: TempDir,
    os: &'static str,
}

impl World {
    /// A computer with a working keychain and the Mac app registered.
    pub(crate) async fn new() -> Self {
        let world = Self::unregistered(KeychainState::Available).await;
        let key = world.app.public_key();
        world.service.register_key(&key).await.unwrap();
        world
    }

    pub(crate) async fn unregistered(state: KeychainState) -> Self {
        Self::on("linux", state).await
    }

    pub(crate) async fn on(os: &'static str, state: KeychainState) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mainframe.db");
        let db = Db::spawn(move || DatabaseManager::open(&path)).unwrap();
        let (project, coordinator, finch, chat) = db.call(|db| Ok(seed(db))).await.unwrap();
        let keychain = FakeKeychain::default();
        keychain.set_state(state);
        Self {
            service: start(&db, dir.path(), &keychain, os).await,
            keychain,
            db,
            app: Signer::new([7; 32]),
            project,
            coordinator,
            finch,
            chat,
            dir,
            os,
        }
    }

    /// The service a restarted daemon has.
    pub(crate) async fn restarted(&self) -> Arc<CredentialService> {
        start(&self.db, self.dir.path(), &self.keychain, self.os).await
    }

    /// Asks and signs in one step, as the app does with an entered value.
    pub(crate) async fn approved(
        &self,
        change: Change,
        value: Option<&str>,
    ) -> Result<Applied, CredentialFailure> {
        let request = self.service.ask(change, None).await?;
        let approval = self.app.sign(&request, value);
        self.service.approve(&request.id, approval).await
    }

    /// A request with a value from the paired device "Phone".
    pub(crate) async fn ask_from_phone(
        &self,
        change: Change,
        value: &str,
    ) -> Result<PendingRequest, CredentialFailure> {
        let paired = self.db.call(|db| db.devices.add("phone", "Phone"));
        paired.await.unwrap();
        let sent = SentValue {
            value: SecretValue::new(value.into()),
            device_id: "phone".into(),
        };
        self.service.ask(change, Some(sent)).await
    }

    pub(crate) async fn rename(&self, id: &str, name: &str) -> Result<Applied, CredentialFailure> {
        let change = Change::Rename {
            credential_id: id.into(),
            name: name.into(),
        };
        self.approved(change, None).await
    }

    /// Runs `during` on the database while the next value is being read.
    pub(crate) fn during_next_read(&self, during: impl FnOnce(&DatabaseManager) + Send + 'static) {
        let db = self.db.clone();
        self.keychain.before_next_get(move || {
            let changed = db.call_blocking(move |db| {
                during(db);
                Ok(())
            });
            changed.unwrap();
        });
    }

    /// As long as this is held, a change is being decided.
    pub(crate) async fn deciding(&self) -> tokio::sync::MutexGuard<'_, ()> {
        self.service.changes.lock().await
    }

    /// An approved agent credential for [`HOST`], holding [`SECRET`].
    pub(crate) async fn credential(&self, name: &str) -> String {
        let change = create(name, CredentialPurpose::Agent);
        let applied = self.approved(change, Some(SECRET)).await.unwrap();
        applied.credential.unwrap().id
    }
}

async fn start(db: &Db, dir: &Path, keychain: &FakeKeychain, os: &str) -> Arc<CredentialService> {
    let store = build_for_os(dir, Arc::new(keychain.clone()), os).await;
    CredentialService::start(db.clone(), store, dir).await
}

type Seeded = (String, (String, String), (String, String), String);

fn seed(db: &DatabaseManager) -> Seeded {
    let project = db.projects.create("/project", None).unwrap().id;
    let chat = || {
        let new = NewChat {
            project_id: project.clone(),
            adapter_id: "claude".into(),
            ..Default::default()
        };
        db.chats.create(&new).unwrap().id
    };
    let bot = NewProjectBot {
        name: "Finch".into(),
        adapter_id: "claude".into(),
        ..Default::default()
    };
    let BotCreate::Created(finch) = db.project_bots.create(&project, &bot).unwrap() else {
        panic!("Finch's name is free")
    };
    let coordinator = db.project_bots.directory(&project).unwrap().bots[0]
        .id
        .clone();
    let (home, direct) = (chat(), chat());
    db.project_bots
        .bind_conversation(&coordinator, &home)
        .unwrap();
    db.project_bots
        .bind_conversation(&finch.id, &direct)
        .unwrap();
    let plain = chat();
    (project, (coordinator, home), (finch.id, direct), plain)
}

pub(crate) fn create(name: &str, purpose: CredentialPurpose) -> Change {
    Change::Create {
        name: name.into(),
        purpose,
        hosts: vec![HOST.into()],
        access: CredentialAccess::ReadWrite,
    }
}

pub(crate) fn bot(id: &str) -> Grantee {
    Grantee {
        kind: GranteeKind::Bot,
        id: id.into(),
    }
}

pub(crate) fn project(id: &str) -> Grantee {
    Grantee {
        kind: GranteeKind::Project,
        id: id.into(),
    }
}

/// Every file under `dir` that contains `needle`.
pub(crate) fn files_containing(dir: &Path, needle: &str) -> Vec<String> {
    std::fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap())
        .filter(|entry| {
            let bytes = std::fs::read(entry.path()).unwrap();
            bytes
                .windows(needle.len())
                .any(|part| part == needle.as_bytes())
        })
        .map(|entry| entry.file_name().into_string().unwrap())
        .collect()
}

/// The code a refused request answers with.
pub(crate) fn code<T>(result: Result<T, CredentialFailure>) -> &'static str {
    result.map(|_| ()).unwrap_err().code()
}

impl DaemonCredentialUse {
    /// A call that goes back to its agent at once.
    pub(crate) async fn ask_once(
        &self,
        chat: &str,
        call: &CredentialCall,
    ) -> Result<ports::Approval, PortError> {
        let asked = self.ask(chat, call, self.stops(chat), None).await?;
        if asked.approval == ports::Approval::Waiting {
            self.stopped_waiting(&asked.id);
        }
        Ok(asked.approval)
    }
}
