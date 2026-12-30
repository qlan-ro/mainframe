//! Open connections against the real Cloud, whose tickets are renewed and released.

use std::time::Duration;

use axum::Extension;
use mainframe_cloud::{CloudStore, VerifiedMember, router};
use mainframe_runtime::test_support::poll_until;
use reqwest::{Client, Response, StatusCode};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use super::socket::open;
use super::{Harness, harness_with, serve};

/// Several times the 100 ms between two checks.
const SEVERAL_CHECKS: Duration = Duration::from_millis(700);
const PROJECT: &str = "/v1/projects/northwind";

struct Member {
    store: CloudStore,
    session: VerifiedMember,
    /// Cloud as this sign-in reaches it.
    cloud: String,
    worker: Value,
    gateway: Harness,
    _dir: tempfile::TempDir,
}

async fn call(url: String, body: Value) -> Value {
    let response = Client::new().post(url).json(&body).send().await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    response.json::<Value>().await.unwrap()["data"].take()
}

async fn member() -> Member {
    let dir = tempfile::tempdir().unwrap();
    let store = CloudStore::open(&dir.path().join("cloud.db")).unwrap();
    let person = VerifiedMember {
        session_id: None,
        subject: "idp|james".into(),
        name: "James".into(),
    };
    let grant = store.sign_in(person.clone()).await.unwrap();
    let session = VerifiedMember {
        session_id: Some(grant.session().to_owned()),
        ..person
    };
    let app = router(store.clone()).layer(Extension(session.clone()));
    let cloud = format!("http://{}", serve(app).await);
    let project = json!({"id":"northwind", "name":"Northwind"});
    call(format!("{cloud}/v1/projects"), project).await;
    let studio = json!({"requestId":"studio", "name":"Studio", "publicId":"studio"});
    let worker = call(format!("{cloud}{PROJECT}/workers"), studio).await;
    let gateway = harness_with(|config| {
        config.project = "northwind".into();
        config.worker = worker["id"].as_str().unwrap().into();
        config.workspace = worker["workspaceId"].as_str().unwrap().into();
        config.check_url = format!("{cloud}/v1/worker-access/check").parse().unwrap();
        config.stream_url = format!("{cloud}/v1/worker-access/stream").parse().unwrap();
    })
    .await;
    Member {
        store,
        session,
        cloud,
        worker,
        gateway,
        _dir: dir,
    }
}

impl Member {
    async fn worker_call(&self, path: &str, body: Value) -> Value {
        let id = self.worker["id"].as_str().unwrap();
        call(format!("{}{PROJECT}/workers/{id}/{path}", self.cloud), body).await
    }

    async fn ticket(&self, body: Value) -> String {
        let issued = self.worker_call("access", body).await;
        issued["ticket"].as_str().unwrap().to_owned()
    }

    async fn release(&self, body: Value) {
        self.worker_call("access/release", body).await;
    }

    async fn renew(&self, old: &str) -> String {
        let next = self.ticket(json!({"renews":old})).await;
        self.release(json!({"ticket":old, "renewed":true})).await;
        next
    }

    async fn download(&self, ticket: &str) -> Response {
        let url = format!("{}/api/chats/stream", self.gateway.url);
        let request = Client::new().get(url).bearer_auth(ticket);
        request.send().await.unwrap()
    }

    async fn connect(&self, ticket: &str) -> Connections {
        let (socket, head) = open(&self.gateway, &format!("?token={ticket}")).await;
        assert!(head.starts_with("HTTP/1.1 101"), "{head}");
        let download = self.download(ticket).await;
        assert_eq!(download.status(), StatusCode::OK);
        Connections { socket, download }
    }
}

struct Connections {
    socket: TcpStream,
    download: Response,
}

impl Connections {
    async fn assert_open(&mut self) {
        let reading = async { while self.download.chunk().await.unwrap().is_some() {} };
        let ended = tokio::time::timeout(SEVERAL_CHECKS, reading).await;
        assert!(ended.is_err(), "the download ended");
        self.socket.write_all(b"ping").await.unwrap();
        let mut reply = [0_u8; 4];
        self.socket.read_exact(&mut reply).await.unwrap();
        assert_eq!(&reply, b"ping");
    }

    async fn assert_ended(mut self, why: &str) {
        let ending = async {
            while let Ok(Some(_)) = self.download.chunk().await {}
            let _ = self.socket.read_to_end(&mut Vec::new()).await;
        };
        let ended = tokio::time::timeout(Duration::from_secs(5), ending).await;
        assert!(ended.is_ok(), "a connection outlived {why}");
    }
}

#[tokio::test]
async fn renewing_a_ticket_keeps_its_connections_and_refuses_the_old_ticket() {
    let m = member().await;
    let first = m.ticket(json!({})).await;
    let mut held = m.connect(&first).await;
    let second = m.renew(&first).await;
    held.assert_open().await;
    assert_eq!(m.download(&first).await.status(), StatusCode::UNAUTHORIZED);

    let third = m.renew(&second).await;
    let mut newer = m.connect(&third).await;
    held.assert_open().await;
    newer.assert_open().await;
    m.release(json!({"ticket":third})).await;
    held.assert_ended("signing out").await;
    newer.assert_ended("signing out").await;
}

#[tokio::test]
async fn ending_the_account_session_or_the_grant_ends_renewed_connections() {
    let m = member().await;
    let first = m.ticket(json!({})).await;
    let held = m.connect(&first).await;
    m.renew(&first).await;
    m.store.sign_out(m.session.clone(), false).await.unwrap();
    held.assert_ended("the account session").await;

    let m = member().await;
    let first = m.ticket(json!({})).await;
    let held = m.connect(&first).await;
    m.renew(&first).await;
    let end = json!({"revision":1, "requestId":"end"});
    m.worker_call("retire", end).await;
    held.assert_ended("the grant").await;
}

#[tokio::test]
async fn a_cloud_that_names_no_stream_is_asked_about_the_ticket() {
    let h = super::harness().await;
    let (mut socket, head) = open(&h, &format!("?token={}", super::TICKET)).await;
    assert!(head.starts_with("HTTP/1.1 101"), "{head}");
    let asked = poll_until(
        Duration::from_secs(5),
        Duration::from_millis(10),
        async || h.cloud.lock().unwrap().checks.len() > 3,
    );
    asked.await.unwrap();
    socket.write_all(b"ping").await.unwrap();
    socket.read_exact(&mut [0_u8; 4]).await.unwrap();
}

#[tokio::test]
async fn losing_cloud_ends_open_connections() {
    let h = super::harness().await;
    let (socket, _) = open(&h, &format!("?token={}", super::TICKET)).await;
    let url = format!("{}/api/chats/stream", h.url);
    let request = Client::new().get(url).bearer_auth(super::TICKET);
    let download = request.send().await.unwrap();
    h.cloud.lock().unwrap().broken = true;
    let held = Connections { socket, download };
    held.assert_ended("the last answer from Cloud").await;
}
