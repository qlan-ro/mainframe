use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::Request;
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};

use http_body_util::BodyExt;
use hyper::body::Incoming;
use hyper_util::rt::TokioIo;
use mainframe_runtime::auth::gateway_key::GATEWAY_KEY_HEADER;
use serde_json::json;
use tokio::net::UnixStream;

use crate::access::Guard;
use crate::config::Config;

pub(crate) type BoxError = Box<dyn std::error::Error + Send + Sync>;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);

const REQUEST_HEADERS: [HeaderName; 6] = [
    header::CONTENT_TYPE,
    header::ACCEPT,
    header::RANGE,
    header::IF_NONE_MATCH,
    header::IF_MODIFIED_SINCE,
    header::IF_MATCH,
];

const RESPONSE_HEADERS: [HeaderName; 12] = [
    HeaderName::from_static("x-output-truncated"),
    header::ACCESS_CONTROL_EXPOSE_HEADERS,
    // Without these an agent's page would run unconfined, or be refused by the frame.
    header::CONTENT_SECURITY_POLICY,
    HeaderName::from_static("cross-origin-resource-policy"),
    header::CONTENT_TYPE,
    header::CONTENT_LENGTH,
    header::CONTENT_DISPOSITION,
    header::CACHE_CONTROL,
    header::ETAG,
    header::LAST_MODIFIED,
    header::CONTENT_RANGE,
    header::ACCEPT_RANGES,
];

pub(crate) fn fail(status: StatusCode, message: &str) -> Response {
    let mut response = (status, axum::Json(json!({ "error": message }))).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

pub(crate) fn copy(from: &HeaderMap, to: &mut HeaderMap, names: &[HeaderName]) {
    for name in names {
        for value in from.get_all(name) {
            to.append(name.clone(), value.clone());
        }
    }
}

/// Nothing is sent before the listener proves to be this login's own process.
async fn connect(config: &Config) -> Result<UnixStream, BoxError> {
    let connecting = UnixStream::connect(&config.daemon_socket);
    let stream = tokio::time::timeout(CONNECT_TIMEOUT, connecting).await??;
    if stream.peer_cred()?.uid() != config.daemon_uid {
        tracing::error!("another login answers on the daemon's socket, so nothing was sent");
        return Err("the daemon's socket belongs to another login".into());
    }
    Ok(stream)
}

/// Sends one request to the private daemon over a fresh connection.
pub(crate) async fn send<B>(
    config: &Config,
    mut request: hyper::Request<B>,
) -> Result<Response<Incoming>, BoxError>
where
    B: hyper::body::Body + Send + 'static,
    B::Data: Send,
    B::Error: Into<BoxError>,
{
    let stream = connect(config).await?;
    let mut key = HeaderValue::from_str(config.daemon_key.expose())?;
    key.set_sensitive(true);
    request.headers_mut().insert(GATEWAY_KEY_HEADER, key);
    let host = HeaderValue::from_static("localhost");
    request.headers_mut().insert(header::HOST, host);
    let (mut sender, connection) =
        hyper::client::conn::http1::handshake(TokioIo::new(stream)).await?;
    tokio::spawn(async move { connection.with_upgrades().await });
    Ok(sender.send_request(request).await?)
}

fn guarded(body: Incoming, guard: Option<Guard>) -> Body {
    let Some(guard) = guard else {
        return Body::new(body);
    };
    let revoked = Box::pin(guard.revoked());
    let frames = futures_util::stream::unfold(Some((body, revoked)), |state| async move {
        let (mut body, mut revoked) = state?;
        loop {
            tokio::select! {
                frame = body.frame() => match frame? {
                    Err(error) => return Some((Err(BoxError::from(error)), None)),
                    Ok(frame) => if let Ok(data) = frame.into_data() {
                        return Some((Ok::<Bytes, BoxError>(data), Some((body, revoked))));
                    },
                },
                () = &mut revoked => return Some((Err("access ended".into()), None)),
            }
        }
    });
    Body::from_stream(frames)
}

/// Forwards one ordinary HTTP request, dropping its credentials and identity.
pub(crate) async fn forward(
    request: Request,
    config: &Config,
    target: String,
    guard: Option<Guard>,
) -> Response {
    let (parts, body) = request.into_parts();
    let Ok(mut upstream) = hyper::Request::builder()
        .method(parts.method)
        .uri(target)
        .body(body)
    else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request");
    };
    let headers = upstream.headers_mut();
    copy(&parts.headers, headers, &REQUEST_HEADERS);
    headers.insert(
        header::ACCEPT_ENCODING,
        HeaderValue::from_static("identity"),
    );
    match send(config, upstream).await {
        Ok(response) => {
            let (parts, body) = response.into_parts();
            let mut out = Response::new(guarded(body, guard));
            *out.status_mut() = parts.status;
            copy(&parts.headers, out.headers_mut(), &RESPONSE_HEADERS);
            out
        }
        Err(_) => fail(StatusCode::BAD_GATEWAY, "Worker unavailable"),
    }
}
