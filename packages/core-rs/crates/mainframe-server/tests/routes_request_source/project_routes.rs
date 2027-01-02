//! The routes that projects, teams and shared bots add.

use super::{SECRET, TUNNEL, with_headers};
use crate::support::{TestServer, TestServerOptions, spawn_test_server_with};
use mainframe_server::shared_bot::SharedBotConfig;
use reqwest::{Client, StatusCode};
use serde_json::json;

/// A route of each area that projects and teams use. The server has none of these projects.
const PROJECT_ROUTES: [&str; 21] = [
    "GET /api/projects/mainframe-no-project/bots",
    "GET /api/projects/p1/bots",
    "GET /api/projects/p1/bots/consults",
    "GET /api/projects/p1/bots/handoffs",
    "GET /api/projects/p1/bots/skills",
    "GET /api/projects/p1/cloud-link",
    "POST /api/projects/named",
    "POST /api/projects/clones",
    "GET /api/projects/handoffs",
    "POST /api/projects/handoffs/receive",
    "POST /api/projects/p1/continuations/stage",
    "PUT /api/projects/p1/continuations/m1/bundle",
    "POST /api/chats/c1/move/commit",
    "POST /api/chats/c1/move/offer/serve",
    "POST /api/projects/p1/artifact-previews/draft/a1/1",
    "GET /api/html-preview-document/artifact/page",
    "GET /api/credentials",
    "POST /api/credentials/requests",
    "GET /api/relay/unverified",
    "POST /api/relay/trust",
    "POST /api/voice/live",
];

/// The status, and whether a route gave it rather than one of the checks before it.
async fn answered(
    server: &TestServer,
    route: &str,
    headers: &[(&str, &str)],
) -> (StatusCode, bool) {
    let (method, path) = route.split_once(' ').unwrap();
    let request = Client::new().request(method.parse().unwrap(), server.http_url(path));
    let request = match path.rsplit('/').next() {
        Some("bundle") => request
            .header("Content-Type", "application/x-mainframe-move")
            .body("bytes"),
        _ if method == "GET" => request,
        _ => request.json(&json!({})),
    };
    let response = with_headers(request, headers).send().await.unwrap();
    let status = response.status();
    let body = response.text().await.unwrap();
    let checks = [
        "Origin not allowed",
        "origin_not_allowed",
        "This origin is not allowed",
        "Host not allowed",
        "Expected Content-Type",
        "\"Unauthorized\"",
    ];
    (status, !checks.iter().any(|check| body.contains(check)))
}

pub(super) async fn assert_reached(server: &TestServer, client: &str, headers: &[(&str, &str)]) {
    for route in PROJECT_ROUTES {
        // Voice asks for a token of its own on this machine.
        if route.contains("/voice/") && !headers.contains(&TUNNEL[1]) {
            continue;
        }
        let (status, by_route) = answered(server, route, headers).await;
        assert!(by_route, "{client} {route} {status}");
    }
}

pub(super) async fn assert_refused(server: &TestServer, headers: &[(&str, &str)]) {
    for route in PROJECT_ROUTES {
        let refused = answered(server, route, headers).await;
        let expected = (StatusCode::FORBIDDEN, false);
        assert_eq!(refused, expected, "{headers:?} {route}");
    }
}

#[tokio::test]
async fn a_shared_bot_answers_its_members_at_any_address() {
    let server = spawn_test_server_with(TestServerOptions {
        auth_secret: Some(SECRET.into()),
        shared_bot: Some(SharedBotConfig {
            bot_id: "bot-1".into(),
            cloud_project_id: "cloud-1".into(),
            worker_id: "worker-1".into(),
            cloud_url: "http://127.0.0.1:9".parse().unwrap(),
            project_id: "p1".into(),
        }),
        ..TestServerOptions::default()
    })
    .await;
    let bot = ("Host", "bot-1.workers.example.com");
    let desktop = ("Origin", "tauri://localhost");
    let elsewhere = ("Origin", "https://site.example");
    // Without a ticket the bot's own check says no, so 401 means that a request got there.
    for (client, headers, status) in [
        ("phone", &[bot, TUNNEL[1]][..], StatusCode::UNAUTHORIZED),
        (
            "desktop app",
            &[bot, TUNNEL[1], desktop],
            StatusCode::UNAUTHORIZED,
        ),
        (
            "desktop app through a proxy that only forwards",
            &[bot, desktop],
            StatusCode::UNAUTHORIZED,
        ),
        (
            "another site",
            &[bot, TUNNEL[1], elsewhere],
            StatusCode::FORBIDDEN,
        ),
        ("another site here", &[elsewhere], StatusCode::FORBIDDEN),
    ] {
        for route in [
            "GET /shared-bot/sessions",
            "GET /shared-bot/sessions/s1",
            "POST /shared-bot/messages",
            "POST /shared-bot/sessions/s1/stop",
            "POST /shared-bot/sessions/s1/permission",
        ] {
            let (got, _) = answered(&server, route, headers).await;
            assert_eq!(got, status, "{client} {route}");
        }
    }
}
