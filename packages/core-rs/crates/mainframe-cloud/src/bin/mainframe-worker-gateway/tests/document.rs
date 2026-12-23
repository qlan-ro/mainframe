//! A page an agent rendered, which a frame loads with the daemon's one-time ticket.

use std::sync::{Arc, Mutex};

use axum::extract::{Path, Request, State};
use axum::http::{HeaderName, header};
use axum::response::{IntoResponse, Response};
use reqwest::{Client, StatusCode};

use super::{DAEMON_KEY, Daemon, Harness, TICKET, harness, record};

const PAGE_TICKET: &str = "page-ticket_01";
const POLICY: &str = "sandbox allow-scripts; default-src 'none'";

/// Answers like the daemon: a page only for its own ticket.
pub(super) async fn page(
    State(daemon): State<Arc<Mutex<Daemon>>>,
    Path(id): Path<String>,
    request: Request,
) -> Response {
    record(&daemon, &request);
    if id == "unconfined" {
        return "<p>no policy</p>".into_response();
    }
    if id != "hp_1" || request.uri().query() != Some("ticket=page-ticket_01") {
        return StatusCode::NOT_FOUND.into_response();
    }
    let headers = [
        (header::CONTENT_TYPE, "text/html; charset=utf-8"),
        (header::CONTENT_SECURITY_POLICY, POLICY),
        (header::CACHE_CONTROL, "no-store"),
        (
            HeaderName::from_static("cross-origin-resource-policy"),
            "cross-origin",
        ),
    ];
    (headers, "<p>Hello</p>").into_response()
}

async fn load(h: &Harness, method: &str, rest: &str) -> reqwest::Response {
    let method = method.parse().unwrap();
    let url = format!("{}/api/html-preview-document/{rest}", h.url);
    Client::new().request(method, url).send().await.unwrap()
}

#[tokio::test]
async fn a_frame_loads_a_rendered_page_confined_with_only_its_ticket() {
    let h = harness().await;
    let rest = format!("hp_1?ticket={PAGE_TICKET}&token={TICKET}&x=1");
    let response = load(&h, "GET", &rest).await;
    assert_eq!(response.status(), StatusCode::OK);
    for (name, value) in [
        ("content-security-policy", POLICY),
        ("referrer-policy", "no-referrer"),
        ("cache-control", "no-store"),
        ("cross-origin-resource-policy", "cross-origin"),
        ("x-content-type-options", "nosniff"),
    ] {
        assert_eq!(response.headers()[name], value, "{name}");
    }
    assert_eq!(response.text().await.unwrap(), "<p>Hello</p>");

    let seen = h.daemon_requests();
    assert_eq!(seen[0]["query"], format!("ticket={PAGE_TICKET}"));
    assert_eq!(seen[0]["headers"]["x-mainframe-gateway-key"], DAEMON_KEY);
    assert!(!seen[0].to_string().contains(TICKET));
}

#[tokio::test]
async fn a_document_without_a_good_ticket_is_refused() {
    let h = harness().await;
    let ticket = format!("ticket={PAGE_TICKET}");
    for (method, rest) in [
        ("GET", "hp_1".to_owned()),
        ("GET", "hp_1?ticket=".into()),
        ("GET", format!("hp_1?{ticket}&{ticket}")),
        ("HEAD", format!("hp_1?{ticket}")),
        ("POST", format!("hp_1?{ticket}")),
        ("GET", format!("artifact/page?{ticket}")),
        ("GET", format!("workspace/host?{ticket}")),
        ("GET", format!("..%2F..%2Fchats?{ticket}")),
    ] {
        let status = load(&h, method, &rest).await.status();
        assert_eq!(status, StatusCode::NOT_FOUND, "{method} {rest}");
    }
    assert!(h.daemon_requests().is_empty());

    let wrong = load(&h, "GET", "hp_1?ticket=other").await;
    assert_eq!(wrong.status(), StatusCode::NOT_FOUND);
    assert_eq!(wrong.headers()["referrer-policy"], "no-referrer");
    let unconfined = load(&h, "GET", &format!("unconfined?{ticket}")).await;
    assert_eq!(unconfined.status(), StatusCode::BAD_GATEWAY);
}

/// Only a member with access can ask for the ticket that opens a page.
#[tokio::test]
async fn a_page_ticket_is_no_way_to_get_another_one() {
    let h = harness().await;
    let mint = format!("{}/api/chats/c1/html-previews/hp_1?toolCallId=t1", h.url);
    for ticket in [None, Some(PAGE_TICKET)] {
        let mut request = Client::new().post(format!("{mint}&ticket={PAGE_TICKET}"));
        if let Some(ticket) = ticket {
            request = request.bearer_auth(ticket);
        }
        let status = request.send().await.unwrap().status();
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    assert!(h.daemon_requests().is_empty());
    let member = Client::new().post(mint).bearer_auth(TICKET).send().await;
    assert_eq!(member.unwrap().status(), StatusCode::OK);
}
