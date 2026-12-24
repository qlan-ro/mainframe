//! An Expo stand-in, for tests of what a paired phone is told.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use mainframe_services::attachment::AttachmentStore;
use mainframe_services::files::FileWatcherService;
use mainframe_services::push::PushService;
use serde_json::{Value, json};
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};
use wiremock::matchers::method;
use wiremock::{Mock, MockServer, Request, ResponseTemplate};

use crate::ctx::Services;

/// The server, and what it was sent.
pub(crate) struct Expo {
    server: MockServer,
    sent: UnboundedReceiver<Value>,
}

impl Expo {
    pub(crate) async fn start() -> Self {
        let server = MockServer::start().await;
        let (tell, sent) = unbounded_channel();
        let take = move |request: &Request| {
            let mut body: Value = request.body_json().unwrap();
            tell.send(body[0].take()).unwrap();
            ResponseTemplate::new(200).set_body_json(json!({ "data": [] }))
        };
        Mock::given(method("POST"))
            .respond_with(take)
            .mount(&server)
            .await;
        Self { server, sent }
    }

    pub(crate) async fn next(&mut self) -> Value {
        let next = tokio::time::timeout(Duration::from_secs(10), self.sent.recv());
        next.await.expect("no push came").unwrap()
    }

    /// The services of a daemon with one paired phone.
    pub(crate) fn services(&self, dir: &Path) -> Services {
        let push = PushService::with_url(self.server.uri());
        push.register_device("phone", "ExponentPushToken[a]");
        Services {
            attachments: Arc::new(AttachmentStore::new(dir.to_path_buf())),
            push: Arc::new(push),
            watcher: Arc::new(FileWatcherService::new(|_| {})),
        }
    }
}
