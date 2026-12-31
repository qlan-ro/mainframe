use super::{Running, Service, key};
use futures_util::{SinkExt, StreamExt};
use mainframe_cloud::CloudStore;
use serde_json::{Value, json};
use std::time::Duration;
use tokio::{net::TcpStream, time::timeout};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async,
    tungstenite::{
        Message,
        client::IntoClientRequest,
        protocol::{CloseFrame, frame::coding::CloseCode},
    },
};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

impl Running {
    async fn relay(&self, grant: &Value) -> Socket {
        let url = format!("{}/v1/relay", self.base).replace("http", "ws");
        let mut request = url.into_client_request().unwrap();
        let ticket = format!("Bearer {}", grant["ticket"].as_str().unwrap());
        request
            .headers_mut()
            .insert("authorization", ticket.parse().unwrap());
        connect_async(request).await.unwrap().0
    }

    /// Both people share one account here, which is enough to open streams.
    async fn grants(&self, token: &str, count: usize) -> Vec<(Value, Value)> {
        let member = Some(token);
        self.post(member, "/v1/projects", json!({"id":"p","name":"Work"}))
            .await;
        let source = "branch_8kf5Mavp9LWgkT-Hw4J_e";
        let share = json!({"requestId":"first","sourceId":source,"audience":"project"});
        let share = self.post(member, "/v1/projects/p/shares", share).await;
        let path = format!("/v1/projects/p/shares/{}", share["id"].as_str().unwrap());
        let ticket = self
            .post(member, &format!("{path}/source"), json!({}))
            .await;
        let mut poll = key("A");
        poll["publicKey"] = json!("AQ".repeat(21) + "A");
        poll["ticket"] = ticket["ticket"].clone();
        poll["sourceId"] = json!(source);
        poll["action"] = json!("pending");
        self.post(None, "/v1/branch-source", poll.clone()).await;
        let mut pairs = Vec::new();
        for _ in 0..count {
            let viewer = self.post(member, &format!("{path}/relay"), key("B")).await;
            let waiting = self.post(None, "/v1/branch-source", poll.clone()).await;
            let same = |grant: &&Value| grant["connectionId"] == viewer["connectionId"];
            let owner = waiting
                .as_array()
                .unwrap()
                .iter()
                .find(same)
                .unwrap()
                .clone();
            pairs.push((owner, viewer));
        }
        pairs
    }
}

async fn goodbye(socket: &mut Socket) {
    let frame = loop {
        match timeout(Duration::from_secs(5), socket.next())
            .await
            .unwrap()
        {
            Some(Ok(Message::Close(frame))) => break frame,
            Some(Ok(_)) => {}
            other => panic!("the socket ended without a close frame: {other:?}"),
        }
    };
    let expected = CloseFrame {
        code: CloseCode::Away,
        reason: "".into(),
    };
    assert_eq!(frame, Some(expected));
}

#[tokio::test]
async fn a_stop_says_goodbye_on_relays_and_keeps_finished_writes() {
    let mut service = Service::new();
    let token = service.session("James").await;
    let running = service.start().await;
    let grants = running.grants(&token, 2).await;
    let (mut owner, mut viewer) = (
        running.relay(&grants[0].0).await,
        running.relay(&grants[0].1).await,
    );
    let mut waiting = running.relay(&grants[1].1).await;
    owner.send(Message::binary(vec![7; 1024])).await.unwrap();
    let received = viewer.next().await.unwrap().unwrap();
    assert_eq!(received.into_data().len(), 1024);
    let issue = json!({"title":"Last write","requestId":"last"});
    running
        .post(Some(&token), "/v1/projects/p/issues", issue)
        .await;

    running.terminate();
    tokio::join!(
        goodbye(&mut owner),
        goodbye(&mut viewer),
        goodbye(&mut waiting)
    );
    let (success, log) = running.finish().await;
    assert!(success, "{log}");
    assert!(!log.contains("did not finish"), "{log}");
    let log = service.database().with_extension("db-wal");
    assert_eq!(std::fs::metadata(log).map_or(0, |file| file.len()), 0);
    drop(CloudStore::open(&service.database()).unwrap());
    let conn = rusqlite::Connection::open(service.database()).unwrap();
    let title: String = conn
        .query_row("SELECT title FROM issues", [], |row| row.get(0))
        .unwrap();
    assert_eq!(title, "Last write");
}

#[tokio::test]
async fn every_write_confirmed_during_a_stop_is_in_the_database() {
    let mut service = Service::new();
    let token = service.session("James").await;
    let running = service.start().await;
    let project = json!({"id":"p","name":"Work"});
    running.post(Some(&token), "/v1/projects", project).await;
    let mut writes = tokio::task::JoinSet::new();
    for number in 0..100 {
        let title = format!("issue-{number}");
        let url = format!("{}/v1/projects/p/issues", running.base);
        let request = running.http.post(url).bearer_auth(&token);
        let request = request.json(&json!({"title":title,"requestId":title}));
        writes.spawn(async move {
            let response = request.send().await.ok()?;
            response.status().is_success().then_some(title)
        });
    }
    let mut confirmed: Vec<String> = writes
        .join_next()
        .await
        .unwrap()
        .unwrap()
        .into_iter()
        .collect();
    running.terminate();
    confirmed.extend(writes.join_all().await.into_iter().flatten());
    assert!(running.finish().await.0);
    let conn = rusqlite::Connection::open(service.database()).unwrap();
    let mut find = conn.prepare("SELECT 1 FROM issues WHERE title=?1").unwrap();
    assert!(
        confirmed.len() > 1,
        "no write was running when the stop began"
    );
    for title in confirmed {
        assert!(
            find.exists([&title]).unwrap(),
            "{title} was confirmed and lost"
        );
    }
}
