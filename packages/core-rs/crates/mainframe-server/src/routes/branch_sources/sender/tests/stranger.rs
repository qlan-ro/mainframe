use super::*;
use axum::{
    extract::ws::{Message, WebSocketUpgrade},
    routing::get,
};
use mainframe_branch_channel::{Binding, Peer, UNVERIFIED};

type Heard = Arc<Mutex<Vec<Message>>>;

fn peer(name: &str, device: &Device) -> Peer {
    Peer {
        user_id: format!("user-{name}"),
        membership_id: format!("member-{name}"),
        public_key: device.public_key(),
    }
}

/// A Cloud that offers every poll the same invented viewer and records what the worker sends.
async fn dishonest(grant: Grant, heard: Heard) -> Cloud {
    let app = Router::new()
        .route(
            "/v1/branch-source",
            post(async move || Json(json!({"data":[grant]}))),
        )
        .route(
            "/v1/relay",
            get(async move |ws: WebSocketUpgrade| {
                ws.on_upgrade(async move |mut socket| {
                    while let Some(Ok(message)) = socket.recv().await {
                        heard.lock().unwrap().push(message);
                    }
                })
            }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    Cloud::new(&address).unwrap()
}

#[tokio::test]
async fn an_invented_viewer_is_listed_for_the_owner_and_hears_only_a_refusal() {
    let w = Worker::start(reviewed()).await;
    let dir = &w.ctx.core.data_dir;
    let device = Device::load(dir).await.unwrap();
    let stranger = Device::load(&dir.join("stranger")).await.unwrap();
    let grant = Grant {
        connection_id: "forged".into(),
        ticket: "ticket".into(),
        binding: Binding {
            kind: Kind::Share,
            project_id: "north".into(),
            resource_id: "share".into(),
            source_id: "branch_review".into(),
            revision: "1".into(),
            owner: peer("owner", &device),
            viewer: peer("stranger", &stranger),
        },
        introduction: Some("A".repeat(43)),
    };
    let heard = Heard::default();
    let cloud = dishonest(grant, Arc::clone(&heard)).await;
    let source = w.share(&cloud.endpoint, None).await;
    let task = sharing(&w, cloud, source);
    until("the refusal", || !heard.lock().unwrap().is_empty()).await;
    task.abort();
    for message in heard.lock().unwrap().iter() {
        let Message::Close(Some(frame)) = message else {
            panic!("the worker sent {message:?}");
        };
        assert_eq!(frame.code, UNVERIFIED);
    }
    let listed = device.unverified().await.unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].peer, peer("stranger", &stranger));
}
