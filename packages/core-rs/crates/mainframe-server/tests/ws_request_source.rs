//! Which WebSocket upgrades open, by their `Origin` and `Host`. Each first-party
//! client is a row, with the headers it really sends.
#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use crate::support::{
    TestServer, TestServerOptions, WsClient, spawn_test_server, spawn_test_server_with,
};

type Headers = &'static [(&'static str, &'static str)];

const SECRET: &str = "test-secret-key-at-least-32-chars-long!!";
/// These two answer 404 here, because the server has no such project or adapter.
const OTHER_SOCKETS: [&str; 2] = ["/lsp/none/typescript", "/acp/none"];

/// The status of an upgrade: 101 when the socket opened and sent its first event.
async fn upgrade(server: &TestServer, target: &str, headers: Headers) -> u16 {
    match WsClient::connect_with(server.addr, target, None, headers).await {
        Ok(mut socket) => {
            assert_eq!(socket.read_event().await["type"], "connection.ready");
            101
        }
        Err(status) => status,
    }
}

async fn assert_opens(server: &TestServer, query: &str, client: &str, headers: Headers) {
    let events = upgrade(server, &format!("/{query}"), headers).await;
    assert_eq!(events, 101, "{client}");
    for path in OTHER_SOCKETS {
        let status = upgrade(server, &format!("{path}{query}"), headers).await;
        assert_eq!(status, 404, "{client} {path}");
    }
}

async fn development_server(secret: Option<&str>, strict_auth: bool) -> TestServer {
    spawn_test_server_with(TestServerOptions {
        auth_secret: secret.map(Into::into),
        strict_auth,
        development_origins: DEVELOPMENT,
        ..TestServerOptions::default()
    })
    .await
}

const DEVELOPMENT: &str = "http://localhost:5174,http://127.0.0.1:4173";

const LOCAL_CLIENTS: [(&str, Headers); 9] = [
    ("scripts and the test harness", &[]),
    ("localhost by name", &[("Host", "localhost:31415")]),
    ("localhost by IPv6 address", &[("Host", "[::1]:31415")]),
    ("project workspace's gateway", &[("Host", "localhost")]),
    ("desktop app", &[("Origin", "tauri://localhost")]),
    (
        "desktop app on a worker over SSH",
        &[("Host", "127.0.0.1:52011"), ("Origin", "tauri://localhost")],
    ),
    ("named dev server", &[("Origin", "http://localhost:5174")]),
    ("named built UI", &[("Origin", "http://127.0.0.1:4173")]),
    (
        "phone simulator",
        &[
            ("Host", "localhost:31415"),
            ("Origin", "http://localhost:31415"),
        ],
    ),
];

const REMOTE_CLIENTS: [(&str, Headers); 7] = [
    (
        "phone through a tunnel",
        &[
            ("Host", "studio.example.com"),
            ("X-Forwarded-For", "203.0.113.9"),
            ("Origin", "https://studio.example.com"),
        ],
    ),
    (
        "phone whose address names the default port",
        &[
            ("Host", "studio.example.com"),
            ("X-Forwarded-For", "203.0.113.9"),
            ("Origin", "https://Studio.example.com:443"),
        ],
    ),
    (
        "phone on the local network",
        &[
            ("Host", "192.168.1.20:41415"),
            ("X-Forwarded-For", "192.168.1.31"),
            ("Origin", "http://192.168.1.20:41415"),
        ],
    ),
    (
        "phone through a proxy that rewrites Host",
        &[
            ("Host", "127.0.0.1:31415"),
            ("X-Forwarded-Host", "192.168.1.20:41415"),
            ("X-Forwarded-For", "192.168.1.31"),
            ("Origin", "http://192.168.1.20:41415"),
        ],
    ),
    (
        "transcript page on the phone",
        &[
            ("Host", "studio.example.com"),
            ("X-Forwarded-For", "203.0.113.9"),
            ("Origin", "http://127.0.0.1:39827"),
        ],
    ),
    (
        "desktop app on a paired daemon",
        &[
            ("Host", "studio.example.com"),
            ("X-Forwarded-For", "203.0.113.9"),
            ("Origin", "tauri://localhost"),
        ],
    ),
    (
        "desktop app on Windows on a paired daemon",
        &[
            ("Host", "studio.example.com"),
            ("X-Forwarded-For", "203.0.113.9"),
            ("Origin", "http://tauri.localhost"),
        ],
    ),
];

#[tokio::test]
async fn every_client_opens_every_socket() {
    let server = development_server(Some(SECRET), false).await;
    let token = server.register_device_token(SECRET, "phone").await;
    let query = format!("?token={token}");
    for (client, headers) in LOCAL_CLIENTS {
        assert_opens(&server, "", client, headers).await;
    }
    for (client, headers) in REMOTE_CLIENTS {
        assert_opens(&server, &query, client, headers).await;
        assert_eq!(upgrade(&server, "/", headers).await, 401, "{client}");
    }
}

/// Only the phone and a desktop app on Windows send these. Without a token they are let in
/// by no daemon.
const TOKEN_PAGES: [Headers; 2] = [
    &[("Origin", "http://127.0.0.1:39827")],
    &[("Origin", "http://tauri.localhost")],
];

const ELSEWHERE: [Headers; 13] = [
    &[("Origin", "https://site.example")],
    &[("Origin", "http://localhost:3000")],
    &[("Origin", "http://127.0.0.1:3000")],
    &[("Origin", "http://localhost")],
    &[
        ("Host", "studio.example.com"),
        ("X-Forwarded-For", "203.0.113.9"),
        ("Origin", "http://localhost:3000"),
    ],
    &[("Origin", "null")],
    &[("Origin", "http://localhost.site.example")],
    &[("Origin", "http://127.0.0.1:31415@site.example")],
    &[("Host", "site.example")],
    &[("Host", "site.example"), ("Origin", "http://site.example")],
    &[("Host", "site.example"), ("Origin", "http://localhost")],
    &[("Host", "site.example"), ("X-Forwarded-For", "127.0.0.1")],
    &[
        ("Host", "studio.example.com"),
        ("X-Forwarded-For", "203.0.113.9"),
        ("Origin", "https://site.example"),
    ],
];

#[tokio::test]
async fn upgrades_from_elsewhere_are_refused() {
    let server = spawn_test_server(Some(SECRET.into())).await;
    let token = server.register_device_token(SECRET, "phone").await;
    for headers in ELSEWHERE.into_iter().chain(TOKEN_PAGES) {
        for path in ["/", OTHER_SOCKETS[0], OTHER_SOCKETS[1]] {
            let target = format!("{path}?token={token}");
            let status = upgrade(&server, &target, headers).await;
            assert_eq!(status, 403, "{path} {headers:?}");
        }
    }
}

#[tokio::test]
async fn local_addresses_open_without_a_secret() {
    let server = development_server(None, false).await;
    for (client, headers) in LOCAL_CLIENTS {
        assert_opens(&server, "", client, headers).await;
    }
    for headers in ELSEWHERE {
        assert_eq!(upgrade(&server, "/", headers).await, 403, "{headers:?}");
    }
    let forwarded: Headers = &[
        ("Host", "site.example"),
        ("X-Forwarded-For", "203.0.113.9"),
        ("Origin", "http://site.example"),
    ];
    assert_eq!(upgrade(&server, "/", forwarded).await, 403);
    let request = reqwest::Client::new().get(server.http_url("/api/projects"));
    let request = request.header("Host", "site.example");
    let read = request.header("X-Forwarded-For", "203.0.113.9").send();
    assert_eq!(read.await.unwrap().status().as_u16(), 403);
}

#[tokio::test]
async fn forwarded_upgrades_need_a_token() {
    let server = spawn_test_server(Some(SECRET.into())).await;
    let headers: Headers = &[
        ("X-Forwarded-For", "127.0.0.1"),
        ("X-Forwarded-For", "203.0.113.9"),
    ];
    assert_eq!(upgrade(&server, "/", headers).await, 401);
}

#[tokio::test]
async fn a_strict_worker_checks_the_source_and_the_token() {
    let server = development_server(Some(SECRET), true).await;
    let token = server.register_device_token(SECRET, "desktop").await;
    let query = format!("?token={token}");
    for (client, headers) in LOCAL_CLIENTS.into_iter().chain(REMOTE_CLIENTS) {
        assert_opens(&server, &query, client, headers).await;
        assert_eq!(upgrade(&server, "/", headers).await, 401, "{client}");
    }
    for headers in TOKEN_PAGES {
        assert_opens(&server, &query, "a page over SSH", headers).await;
        assert_eq!(upgrade(&server, "/", headers).await, 401, "{headers:?}");
    }
    for headers in ELSEWHERE {
        let status = upgrade(&server, &format!("/{query}"), headers).await;
        assert_eq!(status, 403, "{headers:?}");
    }
}
