//! A server that stands in for the approved host, and records what it got.

use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Request, State};
use axum::response::Response;
use mainframe_orchestration::ports::{BoxFuture, CredentialAuth, CredentialCall};
use mainframe_types::sync::LockExt as _;

use super::{Destination, Outbound};

#[derive(Debug, Clone)]
pub(crate) struct Got {
    pub(crate) method: String,
    pub(crate) uri: String,
    pub(crate) headers: BTreeMap<String, String>,
    pub(crate) body: String,
}

type Answer = Arc<dyn Fn(&Got) -> Response + Send + Sync>;

#[derive(Clone)]
pub(crate) struct Server {
    address: SocketAddr,
    got: Arc<Mutex<Vec<Got>>>,
}

impl Server {
    pub(crate) async fn start(answer: impl Fn(&Got) -> Response + Send + Sync + 'static) -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let server = Self {
            address: listener.local_addr().unwrap(),
            got: Arc::default(),
        };
        let state = (server.got.clone(), Arc::new(answer) as Answer);
        let app = Router::new().fallback(record).with_state(state);
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        server
    }

    pub(crate) fn got(&self) -> Vec<Got> {
        self.got.lock_recover().clone()
    }

    /// Reaches this server under any name, over plain HTTP.
    pub(crate) fn outbound(&self) -> Outbound {
        let address = self.address;
        let locate = move |mut url: reqwest::Url| -> BoxFuture<'static, _> {
            Box::pin(async move {
                url.set_scheme("http").unwrap();
                url.set_port(Some(address.port())).unwrap();
                Ok(Destination {
                    url,
                    addresses: vec![address],
                })
            })
        };
        Outbound {
            locate: Box::new(locate),
        }
    }
}

async fn record(
    State((got, answer)): State<(Arc<Mutex<Vec<Got>>>, Answer)>,
    request: Request,
) -> Response {
    let (parts, body) = request.into_parts();
    let body: Bytes = axum::body::to_bytes(body, 1 << 20).await.unwrap();
    let seen = Got {
        method: parts.method.to_string(),
        uri: parts.uri.to_string(),
        headers: parts
            .headers
            .iter()
            .map(|(name, value)| {
                (
                    name.to_string(),
                    String::from_utf8_lossy(value.as_bytes()).into_owned(),
                )
            })
            .collect(),
        body: String::from_utf8(body.to_vec()).unwrap(),
    };
    got.lock_recover().push(seen.clone());
    answer(&seen)
}

pub(crate) fn call(method: &str, url: &str) -> CredentialCall {
    CredentialCall {
        credential: "Example".into(),
        method: method.into(),
        url: url.into(),
        headers: BTreeMap::new(),
        body: None,
        auth: CredentialAuth::Bearer,
    }
}
