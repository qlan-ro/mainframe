//! The real client against a socket: what it sends, and to whom it refuses to.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::mpsc;

use zeroize::Zeroizing;

use super::daemon::{Approval, Auth, Daemon, HttpDaemon};
use super::failure::Failure;
use super::fakes::create_request;
use super::secret::Secret;

struct Received {
    line: String,
    headers: Vec<String>,
    body: String,
}

/// Answers each request with the next of `answers` and hands over what came.
fn serve(answers: Vec<(&'static str, String)>) -> (url::Url, mpsc::Receiver<Received>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let (send, received) = mpsc::channel();
    std::thread::spawn(move || {
        for (status, body) in answers {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut lines = Vec::new();
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                if line.trim().is_empty() {
                    break;
                }
                lines.push(line.trim().to_ascii_lowercase());
            }
            let length = lines
                .iter()
                .find_map(|l| l.strip_prefix("content-length: "))
                .map_or(0, |l| l.parse().unwrap());
            let mut sent = vec![0; length];
            reader.read_exact(&mut sent).unwrap();
            write!(
                stream,
                "HTTP/1.1 {status}\r\nlocation: http://127.0.0.1:9/\r\nconnection: close\r\n\
                 content-length: {}\r\n\r\n{body}",
                body.len()
            )
            .unwrap();
            let line = lines.remove(0);
            let body = String::from_utf8(sent).unwrap();
            let headers = lines;
            send.send(Received {
                line,
                headers,
                body,
            })
            .unwrap();
        }
    });
    (base.parse().unwrap(), received)
}

fn header<'a>(received: &'a Received, name: &str) -> Option<&'a str> {
    let prefix = format!("{name}: ");
    received
        .headers
        .iter()
        .find_map(|h| h.strip_prefix(&prefix))
}

fn token(text: &str) -> Zeroizing<String> {
    Zeroizing::new(text.to_string())
}

#[test]
fn a_token_and_a_value_leave_this_computer_only_over_https() {
    for (base, allowed) in [
        ("https://studio.example.com", true),
        ("http://127.0.0.1:31500", true),
        ("http://studio.example.com", false),
        ("http://192.168.1.4:31415", false),
        ("http://127.0.0.1.example.com", false),
    ] {
        let made = HttpDaemon::new(base.parse().unwrap(), Auth::Device(token("t")));
        assert_eq!(made.is_ok(), allowed, "{base}");
    }
}

#[test]
fn the_local_daemon_sees_the_app_token_only_when_the_key_is_registered() {
    let status = r#"{"success":true,"data":{"workerId":"w","signingKey":{"keyId":"k"}}}"#;
    let request = serde_json::json!({ "success": true, "data": create_request() });
    let (base, received) = serve(vec![
        ("200 OK", status.into()),
        ("200 OK", request.to_string()),
        ("200 OK", r#"{"success":true,"data":{}}"#.into()),
    ]);
    let daemon = HttpDaemon::new(base, Auth::AppToken(token("app-token"))).unwrap();
    daemon.register_key("key").unwrap();
    assert_eq!(daemon.request("req-1"), Ok(create_request()));
    let value = Secret::from("s3cret".to_string());
    let approval = Approval {
        every_session: false,
        key_id: "k".into(),
        signature: "sig".into(),
        value: Some(&value),
    };
    daemon.approve("req-1", approval).unwrap();

    let sent: Vec<_> = received.iter().collect();
    assert_eq!(sent[0].line, "post /api/credentials/key http/1.1");
    assert_eq!(header(&sent[0], "authorization"), Some("bearer app-token"));
    assert_eq!(header(&sent[1], "authorization"), None);
    let approve = "post /api/credentials/requests/req-1/approve http/1.1";
    assert_eq!(sent[2].line, approve);
    assert_eq!(header(&sent[2], "authorization"), None);
    let body: serde_json::Value = serde_json::from_str(&sent[2].body).unwrap();
    let expected = serde_json::json!({ "everySession":false,"keyId": "k", "signature": "sig", "value": "s3cret" });
    assert_eq!(body, expected);
    for request in &sent {
        assert_eq!(header(request, "origin"), None, "{}", request.line);
    }
}

#[test]
fn a_paired_worker_sees_the_device_token_and_is_not_followed_elsewhere() {
    let (base, received) = serve(vec![
        (
            "409 Conflict",
            r#"{"success":false,"code":"request_stale","error":"x"}"#.into(),
        ),
        ("307 Temporary Redirect", String::new()),
        ("404 Not Found", String::new()),
    ]);
    let daemon = HttpDaemon::new(base, Auth::Device(token("device-token"))).unwrap();
    let approval = || Approval {
        every_session: false,
        key_id: "k".into(),
        signature: "sig".into(),
        value: None,
    };
    let stale = Failure::Refused("request_stale".into());
    assert_eq!(daemon.approve("req-1", approval()), Err(stale));
    assert_eq!(
        daemon.approve("req-1", approval()),
        Err(Failure::Unreachable)
    );
    assert_eq!(daemon.status(), Err(Failure::NotOffered));
    let sent: Vec<_> = received.iter().collect();
    assert!(!sent[0].body.contains("value"), "{}", sent[0].body);
    for request in &sent {
        let bearer = header(request, "authorization");
        assert_eq!(bearer, Some("bearer device-token"));
    }
}
