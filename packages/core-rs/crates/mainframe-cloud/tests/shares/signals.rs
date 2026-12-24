mod access;
mod describe;
mod join;
mod removal;
mod trust;
use tokio::sync::Notify;
mod transfers;
use super::{SHARES, SOURCE, grant};
use crate::support::{Client, Harness, NORTHWIND, Team};
use axum::http::StatusCode;
use mainframe_branch_channel::{Channel, Device, Error, Grant, Side, transcript::Snapshot};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    time::{Duration, timeout},
};

struct Live {
    h: Harness,
    team: Team,
    endpoint: String,
    owner: Device,
    viewer: Device,
    base: String,
    ticket: String,
    ready: Arc<Notify>,
    wire: Arc<Mutex<Vec<u8>>>,
}

async fn listener() -> TcpListener {
    TcpListener::bind("127.0.0.1:0").await.unwrap()
}

async fn tap(
    ready: Arc<Notify>,
    service: std::net::SocketAddr,
    wire: Arc<Mutex<Vec<u8>>>,
) -> String {
    let proxy = listener().await;
    let url = format!("http://{}", proxy.local_addr().unwrap());
    tokio::spawn(async move {
        while let Ok((mut client, _)) = proxy.accept().await {
            let wire = wire.clone();
            let ready = ready.clone();
            tokio::spawn(async move {
                let mut cloud = TcpStream::connect(service).await.unwrap();
                let (mut input, mut output) = cloud.split();
                let (mut worker, mut viewer) = client.split();
                let record = async {
                    let mut buf = [0; 8192];
                    let mut first = true;
                    while let Ok(n) = input.read(&mut buf).await {
                        if n == 0 {
                            break;
                        }
                        if first {
                            ready.notify_waiters();
                            first = false;
                        }
                        if wire.lock().unwrap().len() < 8192 {
                            wire.lock().unwrap().extend(&buf[..n]);
                        }
                        if viewer.write_all(&buf[..n]).await.is_err() {
                            break;
                        }
                    }
                };
                tokio::select! {_=record=>{},_=tokio::io::copy(&mut worker,&mut output)=>{}}
            });
        }
    });
    url
}

impl Live {
    async fn new() -> Self {
        let h = Harness::new();
        let owner = Device::load(&h.dir.path().join("owner")).await.unwrap();
        let viewer = Device::load(&h.dir.path().join("viewer")).await.unwrap();
        let team = join::join(&h, &owner, &viewer).await;
        let server = listener().await;
        let address = server.local_addr().unwrap();
        let app = mainframe_cloud::router(h.store.clone());
        tokio::spawn(async move { axum::serve(server, app).await.unwrap() });
        let id = team.james.post(SHARES, grant()).await.str("id");
        let base = format!("{SHARES}/{id}");
        let ticket = team
            .james
            .post(&format!("{base}/source"), json!({}))
            .await
            .str("ticket");
        let wire = Arc::default();
        let ready = Arc::default();
        let endpoint = tap(Arc::clone(&ready), address, Arc::clone(&wire)).await;
        let live = Self {
            h,
            team,
            endpoint,
            owner,
            viewer,
            base,
            ticket,
            wire,
            ready,
        };
        assert_eq!(live.poll().await, json!([]));
        live
    }

    async fn poll(&self) -> Value {
        self.h.anonymous().post("/v1/branch-source",json!({
            "ticket":self.ticket,"sourceId":SOURCE,"action":"pending","publicKey":self.owner.public_key()
        })).await.data().clone()
    }

    async fn grant(&self) -> Grant {
        self.grant_for(&self.team.olivia, &self.viewer).await
    }

    async fn grant_for(&self, client: &Client, device: &Device) -> Grant {
        let key = json!({"publicKey":device.public_key()});
        let data = client.post(&format!("{}/relay", self.base), key).await;
        serde_json::from_value(data.data().clone()).unwrap()
    }

    async fn connect(&self, g: Grant) -> (Result<Channel, Error>, Result<Channel, Error>) {
        let owner = async {
            timeout(Duration::from_secs(3), self.ready.notified())
                .await
                .unwrap();
            let offer = serde_json::from_value(self.poll().await[0].clone()).unwrap();
            self.owner
                .connect(&self.endpoint, &offer, Side::Owner)
                .await
        };
        tokio::join!(owner, self.viewer.connect(&self.endpoint, &g, Side::Viewer))
    }

    async fn pair(&self) -> (Channel, Channel) {
        let (a, b) = self.connect(self.grant().await).await;
        (a.unwrap(), b.unwrap())
    }
}

const MARKER: &str = "confidential text from the worker";
async fn frame(a: &mut Channel, b: &mut Channel) {
    let bytes =
        serde_json::to_vec(&json!({"rows":[{"text":MARKER}],"revision":"v1","title":"chat"}))
            .unwrap();
    let mut snapshot = Snapshot::default();
    let send = async {
        let request = a.request().await.unwrap();
        a.respond(&mut Snapshot::default(), request, &bytes)
            .await
            .unwrap();
    };
    let (_, received) = tokio::join!(send, b.next_frame(&mut snapshot));
    assert_eq!(
        serde_json::from_slice::<Value>(&received.unwrap().unwrap()).unwrap(),
        serde_json::from_slice::<Value>(&bytes).unwrap()
    );
}

#[tokio::test]
async fn relay_only_sees_ciphertext_and_drops_removed_viewers() {
    let live = Live::new().await;
    let (mut a, mut b) = live.pair().await;
    live.wire.lock().unwrap().clear();
    frame(&mut a, &mut b).await;
    let wire = live.wire.lock().unwrap().clone();
    assert!(wire.len() > MARKER.len());
    let absent = |data: &[u8]| !data.windows(MARKER.len()).any(|w| w == MARKER.as_bytes());
    assert!(absent(&wire));
    let before = live
        .h
        .store
        .transact(|tx| Ok(tx.total_changes()))
        .await
        .unwrap();
    frame(&mut a, &mut b).await;
    let after = live
        .h
        .store
        .transact(|tx| Ok(tx.total_changes()))
        .await
        .unwrap();
    assert_eq!(before, after);
    for file in std::fs::read_dir(live.h.dir.path()).unwrap().flatten() {
        if file.path().is_file() {
            assert!(absent(&std::fs::read(file.path()).unwrap()))
        }
    }
    let member = &live.team.olivia_membership;
    live.team
        .james
        .delete(&format!("{NORTHWIND}/members/{member}"))
        .await
        .data();
    timeout(Duration::from_secs(1), async {
        assert!(a.request().await.is_err());
        assert!(b.next_frame(&mut Snapshot::default()).await.is_err());
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn pinned_keys_survive_reconnect_and_block_substitution() {
    let live = Live::new().await;
    drop(live.pair().await);
    let (mut a, mut b) = live.pair().await;
    frame(&mut a, &mut b).await;
    let viewer = Device::load(&live.h.dir.path().join("viewer"))
        .await
        .unwrap();
    let other = Device::load(&live.h.dir.path().join("other"))
        .await
        .unwrap();
    for field in ["userId", "membershipId", "publicKey"] {
        let mut g = serde_json::to_value(live.grant().await).unwrap();
        g["binding"]["owner"][field] = json!(other.public_key());
        let g = serde_json::from_value(g).unwrap();
        let result = viewer.connect(&live.endpoint, &g, Side::Viewer).await;
        assert!(matches!(result, Err(Error::Unverified(_))), "{field}");
    }
}

#[tokio::test]
async fn a_different_share_cannot_complete_the_handshake() {
    let live = Live::new().await;
    let mut g = live.grant().await;
    g.binding.resource_id.push('x');
    let (a, b) = live.connect(g).await;
    assert!(a.is_err() && b.is_err());
}

#[tokio::test]
async fn revision_and_stop_cancel_pending_and_live_streams() {
    let live = Live::new().await;
    let (mut a, _b) = live.pair().await;
    let old = live.grant().await;
    live.team.james.patch(&live.base,json!({"revision":1,"audience":"selected","membershipIds":[live.team.olivia_membership]})).await.data();
    assert!(
        timeout(Duration::from_secs(1), a.request())
            .await
            .unwrap()
            .is_err()
    );
    assert!(
        live.viewer
            .connect(&live.endpoint, &old, Side::Viewer)
            .await
            .is_err()
    );
    let (mut a, _b) = live.pair().await;
    live.team.james.delete(&live.base).await.data();
    assert!(
        timeout(Duration::from_secs(1), a.request())
            .await
            .unwrap()
            .is_err()
    );
}

#[tokio::test]
async fn connection_limit_counts_pending_viewers() {
    let live = Live::new().await;
    for _ in 0..4 {
        live.grant().await;
    }
    live.team
        .olivia
        .post(
            &format!("{}/relay", live.base),
            json!({"publicKey":live.viewer.public_key()}),
        )
        .await
        .fails(StatusCode::TOO_MANY_REQUESTS, "connection_limit");
}
