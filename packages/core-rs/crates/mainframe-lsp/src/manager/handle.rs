use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use mainframe_runtime::process::{ManagedProcess, StdinPermit, StdinWriteError, StdinWriter};
use mainframe_types::sync::LockExt as _;
use serde_json::Value;
use tokio::sync::Notify;
use tokio::task::JoinHandle;

use super::session::Handshake;
use super::slot::ClientSlot;
use crate::framing;
use crate::protocol::{self, ServerMessage};

/// The id of the daemon's own `shutdown` request, matched against the
/// server's responses to detect the acknowledgement.
pub(super) const SHUTDOWN_REQUEST_ID: &str = "mainframe-shutdown";

/// One running language server. Its stdout pump lives as long as the child,
/// so editor sessions can come and go without losing the pipe.
pub struct LspServerHandle {
    pub(super) key: String,
    pub(super) project_id: String,
    pub(super) language: String,
    pub(super) project_path: PathBuf,
    pub(super) pid: u32,
    pub(super) process: ManagedProcess,
    pub(super) shared: Arc<Shared>,
}

/// What the handle shares with its stdout pump.
pub(super) struct Shared {
    inner: Mutex<Inner>,
    shutdown_ack: Notify,
    stdin: StdinWriter,
}

#[derive(Default)]
pub(super) struct Inner {
    pub(super) client: Option<ClientSlot>,
    pub(super) idle_timer: Option<JoinHandle<()>>,
    pub(super) handshake: Handshake,
    /// The server got `initialized`, which it accepts once like `initialize`.
    pub(super) initialized_sent: bool,
    awaiting_shutdown_ack: bool,
    /// Set once by the shutdown that owns this handle; nothing attaches or
    /// arms a timer after it.
    pub(super) closing: bool,
}

impl Shared {
    pub(super) fn new(stdin: StdinWriter) -> Self {
        Self {
            inner: Mutex::default(),
            shutdown_ack: Notify::new(),
            stdin,
        }
    }

    pub(super) fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock_recover()
    }

    /// Queues a message for the server without waiting, for callers that
    /// cannot await or must not be held by a server that stopped reading.
    pub(super) fn try_write(&self, json: &str) -> Result<(), StdinWriteError> {
        self.stdin.try_write(framing::encode(json))
    }

    pub(super) fn write_or_log(&self, json: &str, what: &str) {
        if let Err(error) = self.try_write(json) {
            tracing::warn!(%error, "LSP {what} not written to the server");
        }
    }

    /// Routes one message from the server's stdout.
    pub(super) fn route(&self, message: String) {
        let kind = protocol::classify_server(&message);
        let mut inner = self.lock();
        match kind {
            ServerMessage::Request { id } => self.route_request(&mut inner, &id, message),
            ServerMessage::Response { id } => {
                if self.intercept_response(&mut inner, &id, &message)
                    && let Some(client) = &mut inner.client
                {
                    client.deliver(message);
                }
            }
            ServerMessage::Other => {
                if let Some(client) = &mut inner.client {
                    client.deliver(message);
                }
            }
        }
    }

    /// A server request reaches the session at once, even mid-replay, and is
    /// answered here when no session will answer it.
    fn route_request(&self, inner: &mut Inner, id: &Value, message: String) {
        let fallback = serde_json::from_str::<Value>(&message)
            .ok()
            .and_then(|request| protocol::fallback_reply(&request));
        match (&mut inner.client, fallback) {
            (Some(client), fallback) => {
                if let Some(fallback) = fallback {
                    client.unanswered.insert(id.to_string(), fallback);
                }
                client.send_now(message);
            }
            (None, Some(fallback)) => {
                self.write_or_log(&fallback, "reply to a request no editor can answer");
            }
            (None, None) => {}
        }
    }

    /// Consumes the responses the proxy waits for itself; `false` means the
    /// message goes no further.
    fn intercept_response(&self, inner: &mut Inner, id: &Value, message: &str) -> bool {
        if inner.awaiting_shutdown_ack && id.as_str() == Some(SHUTDOWN_REQUEST_ID) {
            inner.awaiting_shutdown_ack = false;
            self.shutdown_ack.notify_one();
            return false;
        }
        if let Handshake::Pending {
            id: pending,
            session,
        } = &inner.handshake
            && id == pending
            && let Ok(response) = serde_json::from_str::<Value>(message)
        {
            let sender = *session;
            return self.settle_handshake(inner, sender, &response);
        }
        true
    }

    /// Answers what a departing session left unanswered and closes the
    /// documents it left open, so the server's state matches no editor.
    pub(super) fn release(&self, slot: &ClientSlot) {
        for fallback in slot.unanswered.values() {
            self.write_or_log(fallback, "reply for a departed session");
        }
        for uri in &slot.open_documents {
            self.write_or_log(&protocol::did_close(uri), "didClose for a departed session");
        }
    }
}

impl LspServerHandle {
    pub(super) fn lock(&self) -> MutexGuard<'_, Inner> {
        self.shared.lock()
    }

    /// Marks the handle closing and takes its session and idle timer, or
    /// returns `None` when it was already closing.
    pub(super) fn begin_close(&self) -> Option<(Option<ClientSlot>, Option<JoinHandle<()>>)> {
        let mut inner = self.lock();
        if std::mem::replace(&mut inner.closing, true) {
            return None;
        }
        Some((inner.client.take(), inner.idle_timer.take()))
    }

    pub(crate) fn language(&self) -> &str {
        &self.language
    }

    /// Waits for room for one client message in the server's stdin queue.
    pub(crate) async fn reserve(&self) -> Result<StdinPermit<'_>, StdinWriteError> {
        self.shared.stdin.reserve().await
    }

    /// Plays `json` as if the server had printed it, for a `cat` server.
    #[cfg(test)]
    pub(crate) async fn write(&self, json: &str) -> Result<(), StdinWriteError> {
        self.shared.stdin.write(framing::encode(json)).await
    }

    pub(super) fn try_write(&self, json: &str) -> Result<(), StdinWriteError> {
        self.shared.try_write(json)
    }

    pub(super) fn expect_shutdown_ack(&self) {
        self.lock().awaiting_shutdown_ack = true;
    }

    pub(super) async fn shutdown_acked(&self) {
        self.shared.shutdown_ack.notified().await;
    }

    /// Routes `message` as if the server had printed it.
    #[cfg(test)]
    pub(crate) fn play(&self, message: &str) {
        self.shared.route(message.to_owned());
    }

    #[cfg(test)]
    pub(crate) fn has_idle_timer(&self) -> bool {
        self.lock().idle_timer.is_some()
    }

    #[cfg(test)]
    pub(crate) fn held_messages(&self) -> usize {
        self.lock().client.as_ref().map_or(0, ClientSlot::held_len)
    }

    #[cfg(test)]
    pub(crate) fn exited(&self) -> bool {
        self.process.exit().exited()
    }
}
