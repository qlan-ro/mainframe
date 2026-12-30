use super::*;
use std::sync::atomic::{AtomicU64, Ordering};
use std::{
    pin::Pin,
    task::{Context, Poll},
};
use tokio::io::{AsyncRead, AsyncReadExt, ReadBuf};

struct Counted<R>(R, Arc<AtomicU64>);

impl<R: AsyncRead + Unpin> AsyncRead for Counted<R> {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<std::io::Result<()>> {
        let before = buf.filled().len();
        let result = Pin::new(&mut self.0).poll_read(cx, buf);
        self.1
            .fetch_add((buf.filled().len() - before) as u64, Ordering::Relaxed);
        result
    }
}

async fn transfer(live: &Live) -> (Channel, Channel) {
    let t = &live.team;
    let base = format!("{NORTHWIND}/handoffs");
    let body = json!({"requestId":"move","sourceId":"work","recipientId":t.olivia_membership,"title":"Fix"});
    let created = t.james.post(&base, body).await;
    let id = created.str("id");
    let offer = format!("{base}/{id}");
    let viewer = json!({"publicKey":live.viewer.public_key()});
    let source = json!({"publicKey":live.owner.public_key(),"state":"ready"});
    let relay = format!("{offer}/relay");
    let poll = format!("{offer}/source");
    if created.str("status") == "pending" {
        t.olivia
            .post(&relay, viewer.clone())
            .await
            .fails(StatusCode::NOT_FOUND, "connection_not_found");
        t.olivia
            .post(&format!("{offer}/accept"), json!({}))
            .await
            .data();
    }
    t.james.post(&poll, source.clone()).await.data();
    let grant: Grant =
        serde_json::from_value(t.olivia.post(&relay, viewer).await.data().clone()).unwrap();
    let worker = async {
        live.ready.notified().await;
        let reply = t.james.post(&poll, source.clone()).await;
        let g = serde_json::from_value(reply.data()["grants"][0].clone()).unwrap();
        live.owner
            .connect(&live.endpoint, &g, Side::Owner)
            .await
            .unwrap()
    };
    let (a, b) = tokio::join!(
        timeout(Duration::from_secs(5), worker),
        live.viewer.connect(&live.endpoint, &grant, Side::Viewer)
    );
    (a.unwrap(), b.unwrap())
}

#[tokio::test]
async fn large_transfer_stops_reading_when_the_destination_stalls_then_finishes() {
    let live = Live::new().await;
    let (a, b) = transfer(&live).await;
    let read = Arc::new(AtomicU64::default());
    let mut source = Counted(tokio::io::repeat(73).take(49_000_000), read.clone());
    let mut output = Vec::new();
    let mut send = Box::pin(a.send_transfer(&mut source, 49_000_000));
    assert!(
        timeout(Duration::from_millis(200), &mut send)
            .await
            .is_err()
    );
    assert!((1..=256 * 1024).contains(&read.load(Ordering::Relaxed)));
    let (sent, received) = tokio::join!(send, b.receive_transfer(&mut output));
    sent.unwrap();
    assert_eq!(received.unwrap(), 49_000_000);
    assert_eq!(output.len(), 49_000_000);
    assert!(output.iter().all(|n| *n == 73));
}

#[tokio::test]
async fn oversized_transfer_is_refused_before_any_file_bytes_are_read() {
    let live = Live::new().await;
    let (a, b) = transfer(&live).await;
    let mut source = tokio::io::repeat(1).take(51_000_000);
    assert!(matches!(
        a.send_transfer(&mut source, 51_000_000).await,
        Err(Error::Size)
    ));
    assert_eq!(source.limit(), 51_000_000);
    let mut out = Vec::new();
    assert!(b.receive_transfer(&mut out).await.is_err());
    assert!(out.is_empty());
}

#[tokio::test]
async fn a_short_read_requires_a_fresh_stream_on_the_same_offer() {
    let live = Live::new().await;
    let (a, b) = transfer(&live).await;
    let mut output = Vec::new();
    let (sent, received) = tokio::join!(
        a.send_transfer(&b"part"[..], 8),
        b.receive_transfer(&mut output)
    );
    assert!(sent.is_err() && received.is_err());
    let (a, b) = transfer(&live).await;
    let mut fresh = Vec::new();
    let (sent, received) = tokio::join!(
        a.send_transfer(&b"complete"[..], 8),
        b.receive_transfer(&mut fresh)
    );
    sent.unwrap();
    assert_eq!(received.unwrap(), 8);
    assert_eq!(fresh, b"complete");
}

#[tokio::test]
async fn taking_back_an_accepted_offer_cuts_the_running_transfer() {
    let live = Live::new().await;
    let (a, b) = transfer(&live).await;
    let offers = format!("{NORTHWIND}/handoffs");
    let id = live.team.james.list(&offers).await[0]["id"].clone();
    let withdraw = format!("{offers}/{}/withdraw", id.as_str().unwrap());
    let mut output = Vec::new();
    let mut running = Box::pin(async {
        tokio::join!(
            a.send_transfer(tokio::io::repeat(1).take(49_000_000), 49_000_000),
            b.receive_transfer(&mut output)
        )
    });
    let early = timeout(Duration::from_millis(50), &mut running).await;
    assert!(early.is_err(), "the transfer must still be running");
    let reply = live.team.james.post(&withdraw, json!({})).await;
    let (sent, received) = timeout(Duration::from_secs(5), running).await.unwrap();
    assert_eq!(reply.str("status"), "withdrawn");
    assert!(sent.is_err() && received.is_err());
    assert!(output.len() < 49_000_000);
}

#[tokio::test]
async fn a_source_poll_writes_only_the_first_key() {
    let live = Live::new().await;
    drop(transfer(&live).await);
    let offers = format!("{NORTHWIND}/handoffs");
    let id = live.team.james.list(&offers).await[0]["id"].clone();
    let source = format!("{offers}/{}/source", id.as_str().unwrap());
    let changes = || live.h.store.transact(|tx| Ok(tx.total_changes()));
    let before = changes().await.unwrap();
    let key = json!({"publicKey":live.owner.public_key()});
    live.team.james.post(&source, key).await.data();
    assert_eq!(changes().await.unwrap(), before);
    let other = json!({"publicKey":live.viewer.public_key()});
    live.team
        .james
        .post(&source, other)
        .await
        .fails(StatusCode::NOT_FOUND, "handoff_not_found");
}

#[tokio::test]
async fn a_source_is_online_only_while_its_worker_asks_for_streams() {
    let live = Live::new().await;
    let t = &live.team;
    let base = format!("{NORTHWIND}/handoffs");
    let body = json!({"requestId":"move","sourceId":"work","recipientId":t.olivia_membership,"title":"Fix"});
    let id = t.james.post(&base, body).await.str("id");
    let source = format!("{base}/{id}/source");
    let online = async || t.olivia.get(&source).await.data()["online"] == true;
    assert!(!online().await);
    let key = |device: &Device| json!({"publicKey": device.public_key()});
    let stranger = t.olivia.post(&source, key(&live.viewer)).await;
    stranger.fails(StatusCode::NOT_FOUND, "handoff_not_found");
    assert!(!online().await, "only the owner's worker counts");
    let waiting = t.james.post(&source, key(&live.owner)).await;
    assert_eq!(
        waiting.data(),
        &json!({"accepted":false,"grants":[]}),
        "nobody accepted yet"
    );
    assert!(online().await);
}

#[tokio::test]
async fn no_stream_opens_until_the_source_is_ready_and_the_recipient_reads_why() {
    let live = Live::new().await;
    let t = &live.team;
    let base = format!("{NORTHWIND}/handoffs");
    let body = json!({"requestId":"move","sourceId":"work","recipientId":t.olivia_membership,"title":"Fix"});
    let offer = format!("{base}/{}", t.james.post(&base, body).await.str("id"));
    let (source, relay) = (format!("{offer}/source"), format!("{offer}/relay"));
    t.olivia
        .post(&format!("{offer}/accept"), json!({}))
        .await
        .data();
    let poll = async |state: &str| {
        let body = json!({"publicKey":live.owner.public_key(),"state":state});
        t.james.post(&source, body).await
    };
    let viewer = json!({"publicKey":live.viewer.public_key()});
    for state in ["waiting", "busy", "review", "files", "size", "git", "other"] {
        let answer = poll(state).await;
        assert_eq!(answer.data(), &json!({"accepted":true,"grants":[]}));
        let seen = t.olivia.get(&source).await;
        assert_eq!(seen.data(), &json!({"online":true,"state":state}));
        let refused = t.olivia.post(&relay, viewer.clone()).await;
        refused.fails(StatusCode::CONFLICT, "source_offline");
    }
    let leak = poll("src/secret.env is new").await;
    assert!(!leak.status.is_success(), "a state names no content");
    poll("ready").await.data();
    t.olivia.post(&relay, viewer).await.data();
    let grants = poll("ready").await.data()["grants"].clone();
    assert_eq!(grants.as_array().unwrap().len(), 1);
}
