//! Stand-ins for Expo's push server.

use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::mpsc;

/// Read one HTTP request and return its JSON body.
pub(super) async fn read_request(stream: &mut tokio::net::TcpStream) -> serde_json::Value {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        let n = stream.read(&mut chunk).await.unwrap();
        assert!(n > 0, "client closed before the body arrived");
        buf.extend_from_slice(&chunk[..n]);
        let text = String::from_utf8_lossy(&buf);
        let Some(header_end) = text.find("\r\n\r\n") else {
            continue;
        };
        let length: usize = text[..header_end]
            .lines()
            .find_map(|line| {
                let (name, value) = line.split_once(':')?;
                name.eq_ignore_ascii_case("content-length")
                    .then(|| value.trim().parse().unwrap())
            })
            .unwrap();
        let body = &buf[header_end + 4..];
        if body.len() >= length {
            return serde_json::from_slice(&body[..length]).unwrap();
        }
    }
}

/// An Expo stand-in answering one batch: tokens in `dead` get a
/// `DeviceNotRegistered` ticket, every other token an ok ticket.
pub(super) async fn expo_stub(dead: &'static [&'static str]) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/", listener.local_addr().unwrap());
    tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let request = read_request(&mut stream).await;
        let tickets: Vec<serde_json::Value> = request
            .as_array()
            .unwrap()
            .iter()
            .map(|message| {
                if dead.contains(&message["to"].as_str().unwrap()) {
                    json!({
                        "status": "error",
                        "message": "not a registered push token",
                        "details": { "error": "DeviceNotRegistered" }
                    })
                } else {
                    json!({ "status": "ok", "id": "ticket" })
                }
            })
            .collect();
        answer(&mut stream, &tickets).await;
    });
    url
}

async fn answer(stream: &mut tokio::net::TcpStream, tickets: &[serde_json::Value]) {
    let body = json!({ "data": tickets }).to_string();
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes()).await.unwrap();
}

pub(super) type Received = mpsc::UnboundedReceiver<serde_json::Value>;

/// An Expo stand-in, with the first message of every request it gets.
pub(super) async fn expo_recorder() -> (String, Received) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/", listener.local_addr().unwrap());
    let (messages, received) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        loop {
            let (mut stream, _) = listener.accept().await.unwrap();
            let request = read_request(&mut stream).await;
            messages.send(request[0].clone()).unwrap();
            answer(&mut stream, &[json!({ "status": "ok", "id": "ticket" })]).await;
        }
    });
    (url, received)
}
