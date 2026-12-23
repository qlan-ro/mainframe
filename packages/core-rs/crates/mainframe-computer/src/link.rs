//! One live connection to the helper: what goes out, and who waits for what.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use mainframe_types::sync::LockExt as _;
use tokio::sync::{mpsc, oneshot};
use tokio_util::sync::CancellationToken;

use crate::protocol::{FromHelper, Reason, ToHelper};

/// A helper that lets this many messages pile up no longer reads its socket.
const QUEUE: usize = 32;

pub(crate) struct Link {
    out: mpsc::Sender<ToHelper>,
    waiting: Mutex<HashMap<u64, oneshot::Sender<FromHelper>>>,
    last_id: AtomicU64,
    pub(crate) closed: CancellationToken,
}

/// Why a request got no reply.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NoReply {
    NotSent,
    /// Sent, so whatever it asked for may have happened.
    Unseen(Reason),
}

struct Forget<'a>(&'a Link, u64);

impl Drop for Forget<'_> {
    fn drop(&mut self) {
        self.0.waiting.lock_recover().remove(&self.1);
    }
}

impl Link {
    pub(crate) fn new() -> (Arc<Self>, mpsc::Receiver<ToHelper>) {
        let (out, queue) = mpsc::channel(QUEUE);
        let link = Self {
            out,
            waiting: Mutex::default(),
            last_id: AtomicU64::new(0),
            closed: CancellationToken::new(),
        };
        (Arc::new(link), queue)
    }

    /// Queued in order, so a cancel never overtakes the request it ends.
    pub(crate) fn send(&self, message: ToHelper) {
        if self.out.try_send(message).is_err() && !self.closed.is_cancelled() {
            tracing::warn!("the computer helper stopped reading");
            self.closed.cancel();
        }
    }

    pub(crate) fn next_id(&self) -> u64 {
        self.last_id.fetch_add(1, Ordering::Relaxed) + 1
    }

    /// Sends `message`, whose `id` is `id`, and waits for its reply.
    pub(crate) async fn ask(
        &self,
        id: u64,
        limit: Duration,
        message: ToHelper,
    ) -> Result<FromHelper, NoReply> {
        let (reply, answered) = oneshot::channel();
        self.waiting.lock_recover().insert(id, reply);
        let _forget = Forget(self, id);
        self.send(message);
        tokio::select! {
            biased;
            reply = answered => reply.map_err(|_| NoReply::Unseen(Reason::Disconnected)),
            () = self.closed.cancelled() => Err(NoReply::Unseen(Reason::Disconnected)),
            () = tokio::time::sleep(limit) => Err(NoReply::Unseen(Reason::TimedOut)),
        }
    }

    /// Hands a reply to its request; one nobody waits for any more is dropped.
    pub(crate) fn deliver(&self, id: u64, message: FromHelper) {
        let waiting = self.waiting.lock_recover().remove(&id);
        if waiting.is_none_or(|reply| reply.send(message).is_err()) {
            tracing::debug!(id, "a late computer helper reply was dropped");
        }
    }
}
