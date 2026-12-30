use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use super::{DAEMON_KEY, Harness, TICKET, harness};

pub(super) async fn open(h: &Harness, query: &str) -> (TcpStream, String) {
    let mut stream = TcpStream::connect(h.address).await.unwrap();
    use base64::Engine;
    let key = base64::engine::general_purpose::STANDARD.encode([1_u8; 16]);
    let request = format!(
        "GET /{query} HTTP/1.1\r\nHost: gateway\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\
         Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut head = Vec::new();
    let mut byte = [0_u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if stream.read(&mut byte).await.unwrap() == 0 {
            break;
        }
        head.push(byte[0]);
    }
    (stream, String::from_utf8(head).unwrap())
}

#[tokio::test]
async fn splices_the_socket_and_disconnects_when_access_ends() {
    let h = harness().await;
    let (mut socket, head) = open(&h, &format!("?token={TICKET}&client=desktop")).await;
    assert!(head.starts_with("HTTP/1.1 101"), "{head}");
    assert!(
        head.to_ascii_lowercase()
            .contains("sec-websocket-accept: accepted")
    );

    socket.write_all(b"ping").await.unwrap();
    let mut reply = [0_u8; 4];
    socket.read_exact(&mut reply).await.unwrap();
    assert_eq!(&reply, b"ping");

    let seen = h.daemon_requests();
    assert_eq!(seen[0]["query"], "client=desktop");
    assert_eq!(seen[0]["headers"]["x-mainframe-gateway-key"], DAEMON_KEY);
    assert!(!seen[0].to_string().contains(TICKET));

    h.revoke();
    let mut rest = Vec::new();
    let closed = tokio::time::timeout(Duration::from_secs(3), socket.read_to_end(&mut rest)).await;
    assert!(closed.is_ok(), "the socket outlived its access");
}

#[tokio::test]
async fn refuses_a_socket_without_an_active_ticket() {
    let h = harness().await;
    for query in ["", "?token=unknown", "?token="] {
        let (_, head) = open(&h, query).await;
        assert!(head.starts_with("HTTP/1.1 401"), "{query}: {head}");
    }
    assert!(h.daemon_requests().is_empty());
}
