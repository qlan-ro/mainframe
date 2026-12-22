//! A facade connection as the prompt tests drive it: every frame the daemon
//! sent it, with throttled updates flushed as the socket loop's tick would.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::sync::mpsc::UnboundedReceiver;

use super::super::facade_conn::FacadeConnection;
use super::super::hub::FacadeHub;

/// How often a waiting client flushes the session's throttled updates.
const TICK: Duration = Duration::from_millis(10);

pub(super) struct Client {
    pub(super) connection: Arc<FacadeConnection>,
    hub: Arc<FacadeHub>,
    rx: UnboundedReceiver<String>,
    frames: Vec<Value>,
    /// Every frame received, in arrival order, taken or not.
    log: Vec<Value>,
}

impl Client {
    pub(super) fn new(
        hub: &Arc<FacadeHub>,
        connection: Arc<FacadeConnection>,
        rx: UnboundedReceiver<String>,
    ) -> Self {
        Self {
            connection,
            hub: Arc::clone(hub),
            rx,
            frames: Vec::new(),
            log: Vec::new(),
        }
    }

    /// Where each frame `wanted` accepts arrived, counting every frame
    /// received so far, taken or not.
    pub(super) fn arrivals(&mut self, wanted: impl Fn(&Value) -> bool) -> Vec<usize> {
        self.pull();
        (0..self.log.len())
            .filter(|&at| wanted(&self.log[at]))
            .collect()
    }

    /// The answer to request `id`, however many updates come first. Allows
    /// for the interrupt a Stop leaves, which a send waits out.
    pub(super) async fn reply(&mut self, id: i64) -> Value {
        self.take(|frame| answers(frame, id)).await
    }

    /// The first frame `wanted` accepts, waiting for it if need be.
    pub(super) async fn take(&mut self, wanted: impl Fn(&Value) -> bool) -> Value {
        let wait = async {
            loop {
                self.pull();
                if let Some(at) = self.frames.iter().position(&wanted) {
                    return self.frames.remove(at);
                }
                if let Ok(Some(frame)) = tokio::time::timeout(TICK, self.rx.recv()).await {
                    self.keep(&frame);
                }
            }
        };
        let waited = tokio::time::timeout(Duration::from_secs(10), wait).await;
        waited.expect("the frame arrives")
    }

    /// Whether a frame `wanted` accepts has come, without waiting.
    pub(super) fn got(&mut self, wanted: impl Fn(&Value) -> bool) -> bool {
        self.pull();
        self.frames.iter().any(wanted)
    }

    /// Request `id` has no answer yet.
    pub(super) fn unanswered(&mut self, id: i64) -> bool {
        !self.got(|frame| answers(frame, id))
    }

    fn pull(&mut self) {
        self.hub.flush_connection(&self.connection);
        while let Ok(frame) = self.rx.try_recv() {
            self.keep(&frame);
        }
    }

    fn keep(&mut self, frame: &str) {
        let frame: Value = serde_json::from_str(frame).unwrap();
        self.log.push(frame.clone());
        self.frames.push(frame);
    }
}

fn answers(frame: &Value, id: i64) -> bool {
    frame["id"] == json!(id) && frame.get("method").is_none()
}
