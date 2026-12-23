//! While the daemon is down, another login may listen where it used to.

use std::path::Path;
use std::sync::{Arc, Mutex};

use reqwest::{Client, StatusCode};
use tokio::io::AsyncReadExt;
use tokio::net::UnixListener;

use super::socket::open;
use super::{Harness, TICKET, harness_with};

const OTHER_LOGIN: u32 = 4_242;

/// One entry per connection, holding every byte it received.
type Received = Arc<Mutex<Vec<Vec<u8>>>>;

fn listen(socket: &Path) -> Received {
    let listener = UnixListener::bind(socket).unwrap();
    let received = Received::default();
    let log = received.clone();
    tokio::spawn(async move {
        loop {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut first = vec![0_u8; 4096];
            let length = stream.read(&mut first).await.unwrap();
            first.truncate(length);
            log.lock().unwrap().push(first);
        }
    });
    received
}

async fn ask(h: &Harness) -> StatusCode {
    let request = Client::new().post(format!("{}/api/chats/c1/messages", h.url));
    let request = request.bearer_auth(TICKET).body("private words");
    request.send().await.unwrap().status()
}

#[tokio::test]
async fn a_listener_of_another_login_gets_neither_the_key_nor_the_request() {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("taken.sock");
    let received = listen(&socket);
    let gateway = |uid: Option<u32>| {
        let socket = socket.clone();
        harness_with(move |config| {
            config.daemon_socket = socket;
            config.daemon_uid = uid.unwrap_or(config.daemon_uid);
        })
    };

    let h = gateway(Some(OTHER_LOGIN)).await;
    assert_eq!(ask(&h).await, StatusCode::BAD_GATEWAY);
    let (_, head) = open(&h, &format!("?token={TICKET}")).await;
    assert!(head.starts_with("HTTP/1.1 502"), "{head}");
    // The same listener under the gateway's own login does get the request.
    ask(&gateway(None).await).await;

    let received = received.lock().unwrap();
    let sizes: Vec<bool> = received.iter().map(Vec::is_empty).collect();
    assert_eq!(sizes, [true, true, false]);
}
