//! Submissions that fail: every attempt waiting on one still gets an answer,
//! and a cancel that arrived first decides what that answer is.

use std::sync::Arc;
use std::time::Duration;

use mainframe_chat::chat_manager::{PromptAdmission, PromptSubmission, SendError};
use mainframe_types::BoxFuture;
use serde_json::{Value, json};
use tokio::sync::{Notify, Semaphore, mpsc};

use super::tests::{keyed, prompt};
use super::*;

/// A port whose send fails once released: by panicking, the only way to
/// reach the admission's `JoinError` path, or by being refused.
struct Failing {
    entered: Notify,
    release: Semaphore,
    panics: bool,
}

impl Failing {
    fn new(release: usize, panics: bool) -> Arc<Self> {
        let release = Semaphore::new(release);
        Arc::new(Self {
            entered: Notify::new(),
            release,
            panics,
        })
    }
}

impl PromptPort for Failing {
    fn knows(&self, _: &str) -> bool {
        true
    }

    fn ready<'a>(&'a self, _: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async {})
    }

    fn submit<'a>(
        &'a self,
        session: &'a str,
        _: PromptSubmission,
    ) -> BoxFuture<'a, Result<PromptAdmission, SendError>> {
        Box::pin(async move {
            self.entered.notify_one();
            drop(self.release.acquire().await);
            assert!(!self.panics, "submit blew up");
            Err(SendError::NotRunning(session.to_owned()))
        })
    }

    fn status<'a>(
        &'a self,
        _: &'a str,
        _: &'a str,
    ) -> BoxFuture<'a, Result<Option<PromptAdmission>, SendError>> {
        Box::pin(async { Ok(None) })
    }

    fn withdraw<'a>(&'a self, _: &'a str, _: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async {})
    }

    fn park<'a>(&'a self, _: &'a str, _: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async {})
    }

    fn reclaim<'a>(&'a self, _: &'a str, _: &'a str) -> BoxFuture<'a, bool> {
        Box::pin(async { false })
    }

    fn pending_stop(&self, _: &str) -> Option<mainframe_chat::chat_manager::PendingStop> {
        None
    }

    fn stop<'a>(&'a self, _: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async {})
    }
}

fn desk_on(
    port: Arc<Failing>,
) -> (
    Arc<PromptDesk>,
    Arc<FacadeConnection>,
    mpsc::UnboundedReceiver<String>,
) {
    let (tx, rx) = mpsc::unbounded_channel();
    let connection = Arc::new(FacadeConnection::new("mock-cli".into(), tx));
    (Arc::new(PromptDesk::new(port)), connection, rx)
}

async fn next_reply(rx: &mut mpsc::UnboundedReceiver<String>) -> Value {
    let frame = tokio::time::timeout(Duration::from_secs(5), rx.recv()).await;
    serde_json::from_str(&frame.unwrap().unwrap()).unwrap()
}

/// A request is a promise with no other end: nothing but its answer settles it.
#[tokio::test]
async fn a_panicked_admission_answers_every_attempt_waiting_on_it() {
    let (desk, connection, mut rx) = desk_on(Failing::new(2, true));
    for id in [1, 2] {
        let request = serde_json::from_value(keyed(id, "chat-1", "hello", "k")).unwrap();
        desk.prompt(request, &connection, Arc::new(NoCommands));
    }
    let mut answered = Vec::new();
    for _ in 0..2 {
        let reply = next_reply(&mut rx).await;
        assert_eq!(reply["error"]["code"], -32603, "{reply}");
        answered.push(reply["id"].clone());
    }
    answered.sort_by_key(|id| id.as_i64());
    assert_eq!(answered, [1, 2]);
}

/// ACP: a prompt received before `session/cancel` and never inserted is
/// answered `-32800`, even when its send fails after the cancel arrived.
#[tokio::test]
async fn a_cancel_during_a_failing_send_answers_cancelled() {
    let port = Failing::new(0, false);
    let (desk, connection, mut rx) = desk_on(Arc::clone(&port));
    desk.prompt(
        serde_json::from_value(prompt(1, "chat-1", "hello")).unwrap(),
        &connection,
        Arc::new(NoCommands),
    );
    port.entered.notified().await;

    desk.cancel_session(Some(json!({ "sessionId": "chat-1" })));
    port.release.add_permits(1);
    let reply = next_reply(&mut rx).await;
    assert_eq!(reply["error"]["code"], -32800, "{reply}");
    assert_eq!(
        reply["error"]["data"]["_mainframe.dev"]["withdrawn"],
        "session_cancel"
    );
}
