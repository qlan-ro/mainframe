use super::*;

mod trusted;

use crate::routes::branch_sources::Cloud;
use axum::{Extension, body::Body};
use mainframe_branch_channel::{Binding, Grant, Kind};
use mainframe_db::branch_sources::Source;
use mainframe_runtime::auth::TokenPayload;
use serde_json::Value;
use tower::ServiceExt;

const APP: &str = "tauri://localhost";

struct Daemon {
    ctx: Arc<AppCtx>,
    owner: Peer,
    _home: tempfile::TempDir,
}

struct Call<'a> {
    from: [u8; 4],
    paired: bool,
    origin: Option<&'a str>,
    kind: Option<&'a str>,
}

const LOCAL: Call<'static> = Call {
    from: [127, 0, 0, 1],
    paired: false,
    origin: Some(APP),
    kind: Some("application/json"),
};

impl Daemon {
    async fn new(personal: bool) -> Self {
        let home = tempfile::tempdir().unwrap();
        let db = crate::Db::spawn(|| {
            mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"))
        })
        .unwrap();
        let ctx = AppCtx::test_builder(db, home.path().join("data"))
            .personal_worker(personal)
            .build()
            .unwrap();
        let device = Device::load(&ctx.core.data_dir).await.unwrap();
        let owner = peer("owner", device.public_key());
        Self {
            ctx: Arc::new(ctx),
            owner,
            _home: home,
        }
    }

    /// Cloud announces a viewer this daemon has never seen.
    async fn announce(&self, name: &str, source: &str) -> Peer {
        let key = Device::load(&self.ctx.core.data_dir.join(name))
            .await
            .unwrap();
        let viewer = peer(name, key.public_key());
        let binding = Binding {
            kind: Kind::Share,
            project_id: "north".into(),
            resource_id: "share".into(),
            source_id: source.into(),
            revision: "1".into(),
            owner: self.owner.clone(),
            viewer: viewer.clone(),
        };
        let grant = Grant {
            connection_id: name.into(),
            ticket: "ticket".into(),
            binding,
            introduction: None,
        };
        let device = Device::load(&self.ctx.core.data_dir).await.unwrap();
        let result = device
            .connect("http://127.0.0.1:9", &grant, Side::Owner)
            .await;
        assert!(matches!(result, Err(Error::Unverified(_))));
        viewer
    }

    async fn publish(&self, source: &str) {
        let source = Source {
            source_id: source.into(),
            chat_id: "chat".into(),
            title: "Launch".into(),
            endpoint: "https://cloud.example".into(),
            ticket: "issued".into(),
            prefix: "prefix".into(),
            count: 1,
        };
        let db = &self.ctx.core.db;
        db.call(move |db| branch_sources::register(db.connection(), &source))
            .await
            .unwrap();
    }

    async fn send(&self, call: Call<'_>, path: &str, body: Option<Value>) -> (StatusCode, Value) {
        let app = routes(&self.ctx)
            .layer(Extension(None::<Cloud>))
            .layer(from_fn(crate::middleware::private))
            .with_state(Arc::clone(&self.ctx));
        let method = if body.is_some() { "POST" } else { "GET" };
        let mut request = axum::http::Request::builder()
            .method(method)
            .uri(format!("/api/relay/{path}"))
            .header("host", "127.0.0.1:4000")
            .extension(ConnectInfo(SocketAddr::from((call.from, 5000))));
        if call.paired {
            request = request.extension(TokenPayload {
                device_id: "phone".into(),
                iat: 0,
                epoch: None,
                unproven: false,
            });
        }
        for (name, value) in [("origin", call.origin), ("content-type", call.kind)] {
            if let Some(value) = value {
                request = request.header(name, value);
            }
        }
        let body = body.map_or_else(Body::empty, |b| Body::from(b.to_string()));
        let response = app.oneshot(request.body(body).unwrap()).await.unwrap();
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), 1 << 20).await;
        let mut value: Value = serde_json::from_slice(&bytes.unwrap()).unwrap();
        (status, value["data"].take())
    }
}

fn peer(name: &str, public_key: String) -> Peer {
    Peer {
        user_id: format!("user-{name}"),
        membership_id: format!("member-{name}"),
        public_key,
    }
}

#[tokio::test]
async fn a_web_page_can_neither_trust_a_device_nor_use_an_invitation() {
    let daemon = Daemon::new(true).await;
    let viewer = json!(daemon.announce("viewer", "branch_a").await);
    let evil = Some("https://evil.example");
    let cases = [
        ("origin", evil, LOCAL.kind, StatusCode::FORBIDDEN),
        (
            "opaque origin",
            Some("null"),
            LOCAL.kind,
            StatusCode::FORBIDDEN,
        ),
        (
            "simple form post",
            Some(APP),
            Some("text/plain"),
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
        ),
        ("no type", None, None, StatusCode::UNSUPPORTED_MEDIA_TYPE),
    ];
    for (case, origin, kind, want) in cases {
        for path in ["trust", "inviter", "invitations", "view"] {
            let call = Call {
                origin,
                kind,
                ..LOCAL
            };
            let (status, _) = daemon.send(call, path, Some(viewer.clone())).await;
            assert_eq!(status, want, "{case} {path}");
        }
    }
    let (_, listed) = daemon.send(LOCAL, "unverified", None).await;
    assert_eq!(listed.as_array().unwrap().len(), 1, "nothing was trusted");
    let (status, _) = daemon.send(LOCAL, "trust", Some(viewer)).await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn a_paired_owner_confirms_on_a_remote_worker_and_nobody_else_can() {
    let daemon = Daemon::new(true).await;
    let viewer = json!(daemon.announce("viewer", "branch_a").await);
    let remote = |paired, origin| Call {
        from: [192, 0, 2, 7],
        paired,
        origin,
        ..LOCAL
    };
    for (call, want) in [
        (remote(false, Some(APP)), StatusCode::UNAUTHORIZED),
        (
            remote(true, Some("https://evil.example")),
            StatusCode::FORBIDDEN,
        ),
    ] {
        let (status, _) = daemon.send(call, "trust", Some(viewer.clone())).await;
        assert_eq!(status, want);
    }
    let (status, _) = daemon.send(remote(true, None), "device", None).await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "invitations stay on this computer"
    );
    let (_, listed) = daemon.send(remote(true, None), "unverified", None).await;
    let item = &listed[0];
    assert_eq!(
        (&item["userId"], &item["role"]),
        (&viewer["userId"], &json!("viewer"))
    );
    assert_eq!(
        (&item["projectId"], &item["sourceId"]),
        (&json!("north"), &json!("branch_a"))
    );
    let (status, _) = daemon
        .send(remote(true, None), "trust", Some(viewer.clone()))
        .await;
    assert_eq!(status, StatusCode::OK);
    let (_, listed) = daemon.send(LOCAL, "unverified", None).await;
    assert_eq!(listed, json!([]));
    let unseen = json!(peer("unseen", viewer["publicKey"].as_str().unwrap().into()));
    let (status, _) = daemon.send(LOCAL, "trust", Some(unseen)).await;
    assert_eq!(
        status,
        StatusCode::NOT_FOUND,
        "only a listed device can be trusted"
    );
}

#[tokio::test]
async fn a_project_worker_shows_only_viewers_of_shares_published_from_it() {
    let daemon = Daemon::new(false).await;
    daemon.publish("branch_mine").await;
    let mine = json!(daemon.announce("mine", "branch_mine").await);
    let other = json!(daemon.announce("other", "branch_other").await);
    let (_, listed) = daemon.send(LOCAL, "unverified", None).await;
    assert_eq!(listed.as_array().unwrap().len(), 1);
    assert_eq!(listed[0]["userId"], mine["userId"]);
    let (status, _) = daemon.send(LOCAL, "trust", Some(other)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = daemon.send(LOCAL, "trust", Some(mine)).await;
    assert_eq!(status, StatusCode::OK);
}
