use super::super::super::tests::{git, repos};
use super::super::super::{Services, router_with};
use crate::chat_test_support::{StubAdapter, StubHistory};
use crate::ctx::AppCtx;
use crate::routes::branch_sources::{self, Cloud};
use crate::routes::route_test_support::{RouteClient, create_chat, new_chat};
use axum::Extension;
use axum::body::Body;
use mainframe_branch_channel::{Device, Invitation, PeerIds};
use mainframe_cloud::{CloudStore, VerifiedMember};
use mainframe_git::GitNetwork;
use mainframe_runtime::test_support::poll_until;
use mainframe_types::chat::ChatMessage;
use mainframe_types::chat_patch::ChatPatch;
use reqwest::StatusCode;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tempfile::TempDir;
use tower::ServiceExt as _;

mod steps;
mod turns;

pub const DONE: &str = "Sign-in is fixed";
const PROJECT: &str = "/v1/projects/northwind";

pub struct Offer(pub Value);

impl Offer {
    pub fn id(&self) -> &str {
        self.0["id"].as_str().unwrap()
    }
    /// The fields a worker is told, as the recipient's device reads them.
    fn accepted(&self, decided_at: &Value) -> Value {
        let mut told = json!({"decidedAt": decided_at});
        for key in ["id", "projectId", "sourceId", "ownerId", "recipientId"] {
            told[key] = self.0[key].clone();
        }
        told
    }
}

pub struct World {
    dir: TempDir,
    store: CloudStore,
    endpoint: String,
    pub owner: RouteClient,
    pub recipient: RouteClient,
    pub mac: PathBuf,
    server: PathBuf,
    chat: String,
    project: String,
    pub ana: String,
    pub bo: String,
}

fn said(id: &str, role: &str, text: &str) -> ChatMessage {
    serde_json::from_value(json!({"id":id,"chatId":"c","type":role,
        "content":[{"type":"text","text":text}],"timestamp":"now"}))
    .unwrap()
}

/// A daemon over the files at `dir`. Opening it again is a restart.
async fn daemon(dir: &Path, endpoint: &str, personal: bool) -> RouteClient {
    let path = dir.with_extension("db");
    let db = crate::Db::spawn(move || mainframe_db::DatabaseManager::open(&path)).unwrap();
    let ctx = AppCtx::test_builder(db, dir.with_extension("data"))
        .personal_worker(personal)
        .build()
        .unwrap();
    let ctx = Arc::new(ctx);
    let history = StubHistory::new(vec![vec![
        said("1", "user", "Fix sign-in"),
        said("2", "assistant", DONE),
    ]]);
    let adapter = StubAdapter::with_history("claude", Arc::new(history));
    ctx.core.adapter_registry.register(adapter);
    let services = Services {
        cloud: Cloud::new(endpoint),
        network: GitNetwork::with_config(vec!["protocol.file.allow=always".into()]),
        ..Services::default()
    };
    let app = router_with(services)
        .merge(branch_sources::router(&ctx))
        .with_state(ctx.clone());
    super::super::watch_kept(&ctx);
    RouteClient::serve(ctx, app).await
}

async fn add_project(worker: &RouteClient, dir: &Path) -> String {
    let path = dir.to_str().unwrap().to_owned();
    let db = &worker.ctx.core.db;
    let project = db.call(move |db| db.projects.create(&path, None));
    project.await.unwrap().id
}

async fn serve_cloud(store: &CloudStore) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}", listener.local_addr().unwrap());
    let app = mainframe_cloud::router(store.clone());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    endpoint
}

impl World {
    pub async fn trusted() -> Self {
        let world = Self::strangers(true).await;
        for (client, peer) in [(&world.owner, "olivia"), (&world.recipient, "james")] {
            let own = if peer == "james" { "olivia" } else { "james" };
            world.introduce(client, own, peer).await;
        }
        world
    }

    /// Two members whose devices never met. `personal` is about the owner's worker.
    pub async fn strangers(personal: bool) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let (mac, server) = repos(&dir);
        std::fs::write(mac.join(".git/info/exclude"), "secret.txt\n").unwrap();
        std::fs::write(mac.join("secret.txt"), "hunter2").unwrap();
        git(&mac, &["remote", "add", "origin", "../origin.git"]);
        git(&mac, &["fetch", "-q", "origin"]);
        let store = CloudStore::open(&dir.path().join("cloud.sqlite")).unwrap();
        let endpoint = serve_cloud(&store).await;
        let owner = daemon(&mac, &endpoint, personal).await;
        let local = add_project(&owner, &mac).await;
        let chat = create_chat(&owner.ctx, new_chat(&local)).await.id;
        let key = chat.clone();
        let native = ChatPatch {
            vendor_session_id: Some("native".into()),
            ..Default::default()
        };
        let db = &owner.ctx.core.db;
        db.call(move |db| db.chats.update(&key, &native))
            .await
            .unwrap();
        let owner = daemon(&mac, &endpoint, personal).await;
        let recipient = daemon(&server, &endpoint, true).await;
        let project = add_project(&recipient, &server).await;
        let mut world = Self {
            dir,
            store,
            endpoint,
            owner,
            recipient,
            mac,
            server,
            chat,
            project,
            ana: String::new(),
            bo: String::new(),
        };
        world.found_project().await;
        world
    }

    async fn found_project(&mut self) {
        let body = json!({"id":"northwind","name":"Northwind"});
        let (_, project) = self.cloud("james", "POST", "/v1/projects", body).await;
        self.ana = project["membershipId"].as_str().unwrap().into();
        self.bo = self.join("olivia").await;
    }

    pub async fn join(&self, name: &str) -> String {
        let ids = self.ids("james", &self.ana).await;
        let home = self.dir.path().join(format!("invite-{name}"));
        let inviter = Device::load(&home.join("a")).await.unwrap();
        let invitee = Device::load(&home.join("b")).await.unwrap();
        let sent = inviter.invite("northwind".into(), ids).await.unwrap();
        let body = json!({"publicKey":sent.public_key,"proof":sent.proof});
        let path = format!("{PROJECT}/invitations");
        let link = self.cloud("james", "POST", &path, body).await.1["link"].clone();
        let preview = "/v1/invitations/preview";
        let (_, seen) = self
            .cloud(name, "POST", preview, json!({"link":link}))
            .await;
        let reply = invitee
            .accept(Invitation {
                project_id: "northwind".into(),
                secret: sent.secret,
                proof: seen["proof"].as_str().unwrap().into(),
                inviter: serde_json::from_value(seen["inviter"].clone()).unwrap(),
                invitee: serde_json::from_value(seen["invitee"].clone()).unwrap(),
            })
            .await
            .unwrap();
        let body = json!({"link":link,"publicKey":reply.public_key,"proof":reply.proof});
        let (_, joined) = self
            .cloud(name, "POST", "/v1/invitations/accept", body)
            .await;
        joined["membershipId"].as_str().unwrap().into()
    }

    async fn ids(&self, name: &str, membership: &str) -> PeerIds {
        let me = self.cloud(name, "GET", "/v1/me", Value::Null).await.1;
        PeerIds {
            user_id: me["id"].as_str().unwrap().into(),
            membership_id: membership.into(),
        }
    }

    /// Runs the honest invitation between two workers, so `client` trusts `peer`.
    async fn introduce(&self, client: &RouteClient, own: &str, peer: &str) {
        let member = |name: &str| if name == "james" { &self.ana } else { &self.bo };
        let other = if peer == "james" {
            &self.owner
        } else {
            &self.recipient
        };
        let near = Device::load(&client.ctx.core.data_dir).await.unwrap();
        let far = Device::load(&other.ctx.core.data_dir).await.unwrap();
        let inviter = self.ids(peer, member(peer)).await;
        let sent = far
            .invite("northwind".into(), inviter.clone())
            .await
            .unwrap();
        let peer = json!({"userId":inviter.user_id,"membershipId":inviter.membership_id,"publicKey":sent.public_key});
        near.accept(Invitation {
            project_id: "northwind".into(),
            secret: sent.secret,
            proof: sent.proof,
            inviter: serde_json::from_value(peer).unwrap(),
            invitee: self.ids(own, member(own)).await,
        })
        .await
        .unwrap();
    }

    /// A signed-in device's request. Answers `data`, or the whole refusal.
    pub async fn cloud(
        &self,
        name: &str,
        method: &str,
        path: &str,
        body: Value,
    ) -> (StatusCode, Value) {
        let member = VerifiedMember {
            session_id: None,
            subject: format!("idp|{name}"),
            name: name.into(),
        };
        let app = mainframe_cloud::router(self.store.clone()).layer(Extension(member));
        let body = match body {
            Value::Null => Body::empty(),
            body => Body::from(body.to_string()),
        };
        let request = axum::http::Request::builder()
            .method(method)
            .uri(path)
            .header("content-type", "application/json")
            .body(body)
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), 1 << 20).await;
        let mut value: Value = serde_json::from_slice(&bytes.unwrap()).unwrap();
        if status.is_success() {
            value = value["data"].take();
        }
        (status, value)
    }

    fn handoff(&self, offer: &Offer, action: &str) -> String {
        format!("{PROJECT}/handoffs/{}/{action}", offer.id())
    }

    pub async fn decide(&self, name: &str, offer: &Offer, action: &str) -> Value {
        let path = self.handoff(offer, action);
        let body = match action {
            "complete" => self.recipient_key().await,
            _ => json!({}),
        };
        let (status, offer) = self.cloud(name, "POST", &path, body).await;
        assert_eq!(status, StatusCode::OK, "{offer}");
        offer
    }

    pub async fn recipient_key(&self) -> Value {
        let list = self.recipient.data("GET /api/projects/handoffs", "").await;
        json!({"publicKey":list["publicKey"]})
    }

    pub async fn accept(&self, offer: &Offer) {
        self.decide("olivia", offer, "accept").await;
    }

    pub async fn online(&self, offer: &Offer) -> bool {
        let path = self.handoff(offer, "source");
        let found = self.cloud("olivia", "GET", &path, Value::Null).await.1;
        found["online"].as_bool().unwrap()
    }
}
