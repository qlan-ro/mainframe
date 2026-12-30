//! The stand-in's front door. `wiremock` cannot upgrade a connection, so this
//! answers sidebands itself and passes everything else on.
#![allow(dead_code, reason = "Each target uses a subset of these helpers")]

use std::sync::{Arc, Mutex};

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Request, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use tokio::net::TcpListener;

/// What a sideband that asks to close its session gets.
#[derive(Debug, Clone, Copy)]
pub enum Ending {
    /// Some other events, then `session.closed`.
    Confirmed,
    Refused,
    Unknown,
    /// The socket closes without a word.
    Dropped,
    Silent,
}

struct Front {
    behind: String,
    http: reqwest::Client,
    ending: Mutex<Ending>,
    seen: Mutex<Vec<(String, Vec<u8>)>>,
}

pub struct OpenAiFront {
    pub url: String,
    front: Arc<Front>,
}

impl OpenAiFront {
    pub async fn spawn(behind: String) -> Self {
        let no_redirect = reqwest::redirect::Policy::none();
        let front = Arc::new(Front {
            behind,
            http: reqwest::Client::builder()
                .redirect(no_redirect)
                .build()
                .unwrap(),
            ending: Mutex::new(Ending::Confirmed),
            seen: Mutex::default(),
        });
        let app = Router::new()
            .route("/v1/live/sessions/{id}/attach", get(sideband))
            .fallback(pass_on)
            .with_state(Arc::clone(&front));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await });
        Self { url, front }
    }

    pub fn set_ending(&self, ending: Ending) {
        *self.front.ending.lock().unwrap() = ending;
    }

    pub fn seen(&self) -> Vec<(String, Vec<u8>)> {
        self.front.seen.lock().unwrap().clone()
    }
}

async fn sideband(
    State(front): State<Arc<Front>>,
    upgrade: WebSocketUpgrade,
    request: Request,
) -> Response {
    let path = request.uri().path().to_owned();
    front.seen.lock().unwrap().push((path, Vec::new()));
    let ending = *front.ending.lock().unwrap();
    match ending {
        Ending::Refused => StatusCode::SERVICE_UNAVAILABLE.into_response(),
        Ending::Unknown => StatusCode::NOT_FOUND.into_response(),
        _ => upgrade.on_upgrade(move |socket| close_session(socket, ending)),
    }
}

async fn close_session(mut socket: WebSocket, ending: Ending) {
    let Some(Ok(Message::Text(asked))) = socket.recv().await else {
        return;
    };
    assert_eq!(asked.as_str(), r#"{"type":"session.close"}"#);
    match ending {
        Ending::Confirmed => {
            for event in ["session.usage.updated", "session.closed"] {
                let event = format!(r#"{{"type":"{event}","event_id":"e"}}"#);
                let _ = socket.send(Message::text(event)).await;
            }
        }
        Ending::Silent => while socket.recv().await.is_some() {},
        _ => {}
    }
}

async fn pass_on(State(front): State<Arc<Front>>, request: Request) -> Response {
    let (parts, body) = request.into_parts();
    let body = to_bytes(body, usize::MAX).await.unwrap().to_vec();
    let path = parts.uri.path().to_owned();
    front.seen.lock().unwrap().push((path, body.clone()));
    let url = format!("{}{}", front.behind, parts.uri);
    let sent = front
        .http
        .request(parts.method, url)
        .headers(parts.headers)
        .body(body)
        .send()
        .await
        .unwrap();
    let status = sent.status();
    (status, Body::from(sent.bytes().await.unwrap())).into_response()
}
