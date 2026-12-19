use axum::body::Body;
use axum::extract::Request;
use axum::http::{HeaderName, HeaderValue, StatusCode, header};
use axum::response::Response;
use http_body_util::Empty;
use hyper::upgrade::OnUpgrade;
use hyper_util::rt::TokioIo;

use crate::access::Guard;
use crate::proxy::{copy, fail, host, send};

const HANDSHAKE: [HeaderName; 4] = [
    header::SEC_WEBSOCKET_KEY,
    header::SEC_WEBSOCKET_VERSION,
    header::SEC_WEBSOCKET_PROTOCOL,
    header::SEC_WEBSOCKET_EXTENSIONS,
];

const ACCEPTED: [HeaderName; 3] = [
    header::SEC_WEBSOCKET_ACCEPT,
    header::SEC_WEBSOCKET_PROTOCOL,
    header::SEC_WEBSOCKET_EXTENSIONS,
];

fn splice(client: OnUpgrade, daemon: OnUpgrade, guard: Guard) {
    tokio::spawn(async move {
        let (Ok(client), Ok(daemon)) = tokio::join!(client, daemon) else {
            return;
        };
        let (mut client, mut daemon) = (TokioIo::new(client), TokioIo::new(daemon));
        tokio::select! {
            _ = tokio::io::copy_bidirectional(&mut client, &mut daemon) => {}
            () = guard.revoked() => {}
        }
    });
}

/// Opens the daemon socket and splices it to the client until access ends.
pub(crate) async fn forward(
    mut request: Request,
    port: u16,
    target: String,
    guard: Guard,
) -> Response {
    let Some(client) = request.extensions_mut().remove::<OnUpgrade>() else {
        return fail(StatusCode::BAD_REQUEST, "Invalid upgrade");
    };
    let Ok(mut upstream) = hyper::Request::get(target).body(Empty::<axum::body::Bytes>::new())
    else {
        return fail(StatusCode::BAD_REQUEST, "Invalid upgrade");
    };
    let headers = upstream.headers_mut();
    copy(request.headers(), headers, &HANDSHAKE);
    headers.insert(header::HOST, host(port));
    headers.insert(header::CONNECTION, HeaderValue::from_static("Upgrade"));
    headers.insert(header::UPGRADE, HeaderValue::from_static("websocket"));
    let Ok(mut response) = send(port, upstream).await else {
        return fail(StatusCode::BAD_GATEWAY, "Worker unavailable");
    };
    if response.status() != StatusCode::SWITCHING_PROTOCOLS {
        return fail(StatusCode::BAD_GATEWAY, "Worker refused the connection");
    }
    let daemon = hyper::upgrade::on(&mut response);
    let mut out = Response::new(Body::empty());
    *out.status_mut() = StatusCode::SWITCHING_PROTOCOLS;
    let headers = out.headers_mut();
    copy(response.headers(), headers, &ACCEPTED);
    headers.insert(header::CONNECTION, HeaderValue::from_static("Upgrade"));
    headers.insert(header::UPGRADE, HeaderValue::from_static("websocket"));
    splice(client, daemon, guard);
    out
}
