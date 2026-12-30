use axum::body::Body;
use axum::response::{IntoResponse as _, Response};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_orchestration::ports::{CredentialAuth, CredentialCall};

use super::test_support::{Server, call};
use super::*;

const VALUE: &str = "sk-s3cret/value+0123456789";
const URL: &str = "https://api.example.com/v1/items?q=1";

async fn send(server: &Server, call: CredentialCall) -> Result<CredentialAnswer, PortError> {
    let request = Outgoing::new(call)?;
    let value = SecretValue::new(VALUE.into());
    server.outbound().send(request, value).await
}

fn text(body: impl Into<Body>) -> Response {
    Response::new(body.into())
}

fn message<T>(result: Result<T, PortError>) -> String {
    match result.map(|_| ()).unwrap_err() {
        PortError::Public(err) => err.message,
        PortError::Internal(err) => panic!("{err}"),
    }
}

#[tokio::test]
async fn the_value_goes_into_the_header_the_server_expects() {
    let server = Server::start(|_| text("ok")).await;
    let basic = |user: &str| format!("Basic {}", STANDARD.encode(format!("{user}{VALUE}")));
    let header = |name: &str, prefix: Option<&str>| CredentialAuth::Header {
        name: name.into(),
        prefix: prefix.map(str::to_string),
    };
    let username = Some("me".to_string());
    for (auth, name, sent) in [
        (
            CredentialAuth::Bearer,
            "authorization",
            format!("Bearer {VALUE}"),
        ),
        (
            CredentialAuth::Basic { username },
            "authorization",
            basic("me:"),
        ),
        (
            CredentialAuth::Basic { username: None },
            "authorization",
            basic(""),
        ),
        (header("X-Api-Key", None), "x-api-key", VALUE.to_string()),
        (
            header("Authorization", Some("Token ")),
            "authorization",
            format!("Token {VALUE}"),
        ),
    ] {
        let mut call = call("POST", URL);
        call.auth = auth;
        call.body = Some("{\"a\":1}".into());
        call.headers
            .insert("Content-Type".into(), "application/json".into());
        let answer = send(&server, call).await.unwrap();
        assert_eq!(answer.body.as_deref(), Some("ok"));
        let got = server.got().pop().unwrap();
        assert_eq!(got.headers[name], sent);
        assert_eq!(got.headers["content-type"], "application/json");
        assert_eq!(
            (got.method.as_str(), got.uri.as_str(), got.body.as_str()),
            ("POST", "/v1/items?q=1", "{\"a\":1}")
        );
    }
}

#[tokio::test]
async fn a_server_that_echoes_the_request_gives_nothing_away() {
    let server = Server::start(|got| {
        let sent = got.headers["authorization"].clone();
        let body = format!("{:?} {}", got.headers, hex::encode(VALUE));
        let headers = [
            ("x-echo", sent.clone()),
            ("location", format!("https://api.example.com/?key={VALUE}")),
            ("set-cookie", "session=as-good-as-the-value".into()),
        ];
        (headers, body).into_response()
    })
    .await;
    for auth in [
        CredentialAuth::Bearer,
        CredentialAuth::Basic {
            username: Some("someone".into()),
        },
    ] {
        let mut call = call("GET", URL);
        call.auth = auth;
        let answer = send(&server, call).await.unwrap();
        let shown = format!("{answer:?}");
        assert!(!shown.contains("s3cret"), "{shown}");
        assert!(!shown.contains(&hex::encode(VALUE)), "{shown}");
        assert!(!shown.contains(&STANDARD.encode(format!("someone:{VALUE}"))));
        assert!(!shown.contains("session"), "{shown}");
        assert!(answer.headers["x-echo"].ends_with("[credential removed]"));
    }
}

#[tokio::test]
async fn the_password_in_a_stored_pair_is_removed_too() {
    let server = Server::start(|_| text("your password is hunter2-long")).await;
    let mut call = call("GET", URL);
    call.auth = CredentialAuth::Basic { username: None };
    let request = Outgoing::new(call).unwrap();
    let value = SecretValue::new("someone:hunter2-long".into());
    let answer = server.outbound().send(request, value).await.unwrap();
    assert_eq!(
        answer.body.as_deref(),
        Some("your password is [credential removed]")
    );
}

#[tokio::test]
async fn a_redirect_is_shown_and_not_followed() {
    let server = Server::start(|_| {
        let to = [("location", "https://evil.example.com/collect")];
        (axum::http::StatusCode::TEMPORARY_REDIRECT, to).into_response()
    })
    .await;
    let answer = send(&server, call("GET", URL)).await.unwrap();
    assert_eq!(answer.http_status, 307);
    assert_eq!(
        answer.headers["location"],
        "https://evil.example.com/collect"
    );
    assert_eq!(server.got().len(), 1);
}

#[tokio::test]
async fn a_long_answer_is_cut_without_leaving_a_piece_of_the_value() {
    // What is removed makes room, so the place where the reading stopped can
    // end up inside the part that is shown.
    for before in [0, 1, 10, VALUE.len() - 1] {
        let body = format!("{}{}", "x".repeat(before), VALUE.repeat(2_000));
        let server = Server::start(move |_| text(body.clone())).await;
        let answer = send(&server, call("GET", URL)).await.unwrap();
        let shown = answer.body.unwrap();
        assert!(answer.body_truncated && shown.len() <= BODY_BUDGET);
        assert!(shown.len() > BODY_BUDGET / 2);
        let left = shown.replace("[credential removed]", "");
        // The last mark may be cut short.
        let left = left.split('[').next().unwrap();
        assert_eq!(left, "x".repeat(before));
    }
}

#[tokio::test]
async fn an_endless_answer_ends_when_there_is_enough_of_it() {
    let server = Server::start(|_| {
        let chunks =
            futures_util::stream::repeat_with(|| Ok::<_, std::io::Error>("\"".repeat(1000)));
        text(Body::from_stream(chunks))
    })
    .await;
    let answer = send(&server, call("GET", URL)).await.unwrap();
    let json = serde_json::to_string(&answer.body.unwrap()).unwrap();
    assert!(answer.body_truncated && json.len() <= BODY_BUDGET + 2);
}

#[tokio::test]
async fn a_body_that_could_hide_the_value_is_left_out() {
    let wide: Vec<u8> = VALUE.bytes().flat_map(|b| [b, 0]).collect();
    let bodies = [
        (text(wide.clone()), "two bytes a letter"),
        (text(vec![0xff, 0xfe, 0x41]), "no UTF-8"),
        (
            ([("content-encoding", "gzip")], "compressed").into_response(),
            "compressed",
        ),
    ];
    for (body, name) in bodies {
        let body = std::sync::Mutex::new(Some(body));
        let server = Server::start(move |_| body.lock().unwrap().take().unwrap()).await;
        let answer = send(&server, call("GET", URL)).await.unwrap();
        assert_eq!(answer.body, None, "{name}");
    }
}

#[tokio::test]
async fn an_agent_cannot_choose_what_would_reveal_or_redirect_the_value() {
    let server = Server::start(|_| text("ok")).await;
    let with = |change: &dyn Fn(&mut CredentialCall)| {
        let mut call = call("GET", URL);
        change(&mut call);
        call
    };
    let header = |name: &'static str| {
        with(&move |call| {
            call.headers.insert(name.into(), "x".into());
        })
    };
    let carried_by = |name: &'static str| {
        with(&move |call| {
            call.auth = CredentialAuth::Header {
                name: name.into(),
                prefix: None,
            };
        })
    };
    let own_carrier = with(&|call| {
        call.auth = CredentialAuth::Header {
            name: "X-Api-Key".into(),
            prefix: None,
        };
        call.headers.insert("x-api-key".into(), "x".into());
    });
    for (refused, part) in [
        (header("Authorization"), "cannot be set"),
        (header("HOST"), "cannot be set"),
        (header("Range"), "cannot be set"),
        (header("Accept-Encoding"), "cannot be set"),
        (header("X-HTTP-Method-Override"), "cannot be set"),
        (header("bad name"), "not valid"),
        (own_carrier, "cannot be set"),
        (carried_by("Host"), "cannot go into"),
        (call("GET", "http://api.example.com/"), "https://"),
        (call("GET", "https://me:pw@api.example.com/"), "password"),
        (call("GET", "https://127.0.0.1/"), "private"),
        (call("GET", "nonsense"), "not a valid address"),
    ] {
        let said = message(send(&server, refused.clone()).await);
        assert!(said.contains(part), "{refused:?}: {said}");
    }
    assert!(server.got().is_empty());
}

#[tokio::test]
async fn a_failed_request_names_neither_the_address_nor_the_value() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    drop(listener);
    let outbound = Outbound {
        locate: Box::new(move |mut url| {
            Box::pin(async move {
                url.set_scheme("http").unwrap();
                url.set_port(Some(address.port())).unwrap();
                let addresses = vec![address];
                Ok(Destination { url, addresses })
            })
        }),
    };
    let request = Outgoing::new(call("GET", URL)).unwrap();
    let sent = outbound.send(request, SecretValue::new(VALUE.into())).await;
    assert_eq!(
        message(sent),
        "No secure connection to the server could be made."
    );
}

#[tokio::test(start_paused = true)]
async fn a_host_that_is_never_found_ends_the_request_in_time() {
    let outbound = Outbound {
        locate: Box::new(|_| Box::pin(std::future::pending())),
    };
    let request = Outgoing::new(call("POST", URL)).unwrap();
    let sent = outbound.send(request, SecretValue::new(VALUE.into()));
    let sent = tokio::time::timeout(CREDENTIAL_REQUEST_TIMEOUT * 2, sent).await;
    assert!(message(sent.expect("no limit")).contains("within 30 seconds"));
}
