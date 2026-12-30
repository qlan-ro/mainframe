use std::path::PathBuf;

use axum::body::{Body, to_bytes};
use axum::http::{Method, Request, StatusCode};
use axum::{Extension, Router};
use mainframe_cloud::{CloudStore, StorageLimits, VerifiedMember, router};
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;

pub struct Harness {
    pub dir: TempDir,
    pub store: CloudStore,
}

impl Harness {
    pub fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let store = CloudStore::open(&dir.path().join("cloud.db")).unwrap();
        Self { dir, store }
    }

    pub fn limited(storage: StorageLimits) -> Self {
        let Self { dir, store } = Self::new();
        let store = store.with_storage(storage);
        Self { dir, store }
    }

    /// Closes the store and opens the same file again.
    pub fn reopen(self) -> Self {
        let Self { dir, store } = self;
        drop(store);
        let store = CloudStore::open(&dir.path().join("cloud.db")).unwrap();
        Self { dir, store }
    }

    pub fn db_path(&self) -> PathBuf {
        self.dir.path().join("cloud.db")
    }

    /// A client whose requests carry `member` as the verified identity, the way
    /// the service's authentication middleware supplies it.
    pub fn client(&self, member: &VerifiedMember) -> Client {
        self.anonymous().with_member(member)
    }

    pub fn queue(&self) -> Client {
        Client {
            app: mainframe_cloud::queue_router(self.store.clone()),
        }
    }

    pub fn anonymous(&self) -> Client {
        Client {
            app: router(self.store.clone()),
        }
    }

    /// Edits the database directly, to simulate the passage of time.
    pub fn sql(&self, sql: &str, params: &[&str]) {
        let conn = rusqlite::Connection::open(self.db_path()).unwrap();
        conn.execute(sql, rusqlite::params_from_iter(params))
            .unwrap();
    }
}

pub fn person(name: &str) -> VerifiedMember {
    let lower = name.to_lowercase();
    VerifiedMember {
        session_id: None,
        subject: format!("idp|{lower}"),
        name: name.into(),
    }
}

#[derive(Clone)]
pub struct Client {
    app: Router,
}

pub struct Reply {
    pub status: StatusCode,
    pub body: Value,
}

impl Reply {
    /// The `data` of a successful reply.
    pub fn data(&self) -> &Value {
        assert_eq!(
            self.status,
            StatusCode::OK,
            "unexpected reply: {}",
            self.body
        );
        &self.body["data"]
    }

    pub fn str(&self, key: &str) -> String {
        self.data()[key].as_str().unwrap().to_owned()
    }

    /// Asserts an error reply with this status and code.
    pub fn fails(&self, status: StatusCode, code: &str) {
        assert_eq!(
            (self.status, self.body["code"].as_str()),
            (status, Some(code)),
            "reply: {}",
            self.body
        );
        assert!(
            self.body["error"].is_string(),
            "missing error message: {}",
            self.body
        );
    }
}

impl Client {
    pub fn of(app: Router) -> Self {
        Self { app }
    }

    pub fn with_member(&self, member: &VerifiedMember) -> Client {
        Client {
            app: self.app.clone().layer(Extension(member.clone())),
        }
    }

    pub async fn send(
        &self,
        method: Method,
        uri: &str,
        body: Option<Value>,
        headers: &[(&str, &str)],
    ) -> Reply {
        let mut request = Request::builder().method(method).uri(uri);
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let body = match body {
            Some(json) => {
                request = request.header("content-type", "application/json");
                Body::from(json.to_string())
            }
            None => Body::empty(),
        };
        let response = self
            .app
            .clone()
            .oneshot(request.body(body).unwrap())
            .await
            .unwrap();
        let status = response.status();
        let bytes = to_bytes(response.into_body(), 16 << 20).await.unwrap();
        let body = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap()
        };
        Reply { status, body }
    }

    pub async fn get(&self, uri: &str) -> Reply {
        self.send(Method::GET, uri, None, &[]).await
    }

    pub async fn post(&self, uri: &str, body: Value) -> Reply {
        self.send(Method::POST, uri, Some(body), &[]).await
    }

    pub async fn patch(&self, uri: &str, body: Value) -> Reply {
        self.send(Method::PATCH, uri, Some(body), &[]).await
    }

    pub async fn put(&self, uri: &str, body: Value) -> Reply {
        self.send(Method::PUT, uri, Some(body), &[]).await
    }

    pub async fn delete(&self, uri: &str) -> Reply {
        self.send(Method::DELETE, uri, None, &[]).await
    }
}

/// Well-formed values for tests that never open a stream. Cloud cannot tell them from real ones.
pub fn device() -> Value {
    json!({"publicKey":"AQ".repeat(21)+"A","proof":"Ag".repeat(21)+"A"})
}

/// The tables a version 9 database had, apart from later columns and `branch_sources`.
pub const BEFORE_HANDOFFS: &str = concat!(
    include_str!("../../src/schema.sql"),
    include_str!("../../src/artifacts/schema.sql"),
    include_str!("../../src/templates/schema.sql"),
    include_str!("../../src/shares/schema.sql"),
    include_str!("../../src/knowledge.sql"),
    include_str!("../../src/workers/schema.sql"),
    include_str!("../../src/bots/schema.sql"),
);

pub const NORTHWIND: &str = "/v1/projects/northwind";
pub const ISSUES: &str = "/v1/projects/northwind/issues";

impl Client {
    pub async fn create_northwind(&self) -> Reply {
        let body = json!({"id": "northwind", "name": "Northwind"});
        self.post("/v1/projects", body).await
    }

    pub async fn invite(&self) -> String {
        self.post(&format!("{NORTHWIND}/invitations"), device())
            .await
            .str("link")
    }

    pub async fn accept(&self, link: &str) -> Reply {
        let mut body = device();
        body["link"] = json!(link);
        self.post("/v1/invitations/accept", body).await
    }

    pub async fn decline(&self, link: &str) -> Reply {
        self.post("/v1/invitations/decline", json!({"link":link}))
            .await
    }

    /// The `data` array of a successful GET.
    pub async fn list(&self, uri: &str) -> Vec<Value> {
        self.get(uri).await.data().as_array().unwrap().clone()
    }
}

pub struct Team {
    pub invitation: String,
    pub james: Client,
    pub olivia: Client,
    pub james_membership: String,
    pub olivia_membership: String,
}

/// James owns Northwind; Olivia joined through an accepted invitation.
pub async fn team(harness: &Harness) -> Team {
    team_on(&harness.anonymous()).await
}

pub async fn team_on(app: &Client) -> Team {
    let james = app.with_member(&person("James"));
    let olivia = app.with_member(&person("Olivia"));
    let created = james.create_northwind().await;
    let invitation = james.invite().await;
    let accepted = olivia.accept(&invitation).await;
    Team {
        invitation,
        james_membership: created.str("membershipId"),
        olivia_membership: accepted.str("membershipId"),
        james,
        olivia,
    }
}
