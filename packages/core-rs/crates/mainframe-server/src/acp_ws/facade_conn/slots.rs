//! The per-session state a connection holds between frames: its claim on a
//! session's lock, its gates awaiting an answer, and the ops a resume's
//! snapshot window buffers. Split out of `facade_conn.rs` for the file
//! limit; the behaviour lives in the parent's `impl FacadeConnection`.

use std::future::Future;
use std::sync::Arc;

use mainframe_acp::GateKind;
use mainframe_acp::encoder::EncodedItem;
use mainframe_acp::encoder::delta::EncodedDelta;
use mainframe_acp::stream::SessionStream;
use mainframe_types::adapter::ControlRequest;

/// The fresh-attach fallback a [`StreamOp::Revision`] carries alongside its
/// incremental delta: a per-container encoding of the WHOLE current snapshot,
/// computed at most once per `handle_display_revision` call no matter how many
/// attached connections or the revision log end up needing it (an unseeded
/// `SessionState`/`RevisionLog`, the fresh-`attach` case). `Arc<dyn Fn...>`
/// because `StreamOp` is `Clone` (buffered, merged) and the same handle is
/// handed to every attached connection's `SessionStream::on_revision_delta`
/// plus `RevisionLog::record_delta`.
pub(crate) type LazyFullEncoding = Arc<dyn Fn() -> Vec<Vec<EncodedItem>> + Send + Sync>;

/// A gate delivered to a connection and not yet answered, keyed by the
/// JSON-RPC id it traveled under. `kind` is how it went out, which decides how
/// the answer parses.
#[derive(Clone)]
pub struct PendingGate {
    pub chat_id: String,
    pub request: ControlRequest,
    pub kind: GateKind,
}

/// One thing that happens to a session's stream. Applied immediately on a
/// seeded stream; buffered in arrival order while a resume's snapshot is in
/// flight, then replayed through the freshly seeded stream.
/// A gate raise carries the rpc id it was delivered under, so the drain can
/// recognize the gate the replay redelivers on its own and not hand the
/// client two live requests for one decision.
#[derive(Clone)]
pub(crate) enum StreamOp {
    /// `delta` is the per-container encoding of only the containers this
    /// revision touched — `SessionStream::on_revision_delta` applies it without
    /// re-comparing settled containers. `full` is the fresh-attach fallback
    /// above, forced only when a stream is unseeded and `delta` is incremental;
    /// the hub never forces it from a buffered op (a drained op always hits a
    /// stream `reset_session` already seeded). `cursor` is the chat's
    /// revision-log boundary once this same display revision was recorded into
    /// it — `None` for a chat with no log, or when the record was a no-op.
    /// Carried alongside the delta rather than recomputed on replay, so a
    /// buffered catch-up frame's cursor is exactly the one the live revision
    /// would have sent, never a later log state read after the fact.
    Revision {
        delta: Arc<EncodedDelta>,
        full: LazyFullEncoding,
        cursor: Option<mainframe_types::acp::extensions::RevisionCursor>,
    },
    Raw {
        payload: String,
        gate_rpc_id: Option<String>,
    },
    /// A frame stating live progress. A resume's follow-up restates the current
    /// value, so its catch-up drops one buffered before it; a page load keeps it.
    Progress(String),
    /// A serialized `_mainframe.dev/turn_update`: delivered only to a
    /// connection that opted into turn rows, through the same FIFO as the
    /// items, so a turn's end never overtakes its last chunk.
    TurnRow(String),
    /// `started_at_ms` is the start the chat recorded when it announced the
    /// turn, so a buffered op replays the exact value the live frame carried.
    TurnStarted {
        started_at_ms: Option<i64>,
    },
    TurnFinished(Option<mainframe_types::acp::update::StopReason>),
    /// The running turn waits on the user: `requires_action` with its start.
    Blocked {
        started_at_ms: Option<i64>,
    },
    Usage(mainframe_types::acp::update::UsageUpdate),
    Retry(mainframe_types::acp::extensions::RetryMarker),
    /// A fact about the chat's background work, for a connection whose
    /// provider reports it.
    Work(Box<mainframe_acp::children::WorkFact>),
    /// The gate with this JSON-RPC id was answered or withdrawn.
    GateSettled(String),
    /// The full history's encoding, once it loads behind a first window read
    /// from adapter pages: the stream is rebased onto its ordinals and held
    /// items whose turn stamp differs are re-sent
    /// (`SessionStream::restamp_held`). Queued, never merged, while a resume's
    /// snapshot or a page is in flight.
    Restamp(Arc<Vec<Vec<EncodedItem>>>),
}

/// A claim on a session's lock, taken on the socket loop and awaited from
/// the spawned task that does the work.
pub enum SessionLockWait {
    /// Uncontended: the guard was available on the spot.
    Held(tokio::sync::OwnedMutexGuard<()>),
    /// Contended: already queued behind the holder, in arrival order.
    Queued(std::pin::Pin<Box<dyn Future<Output = tokio::sync::OwnedMutexGuard<()>> + Send>>),
}

impl SessionLockWait {
    /// Take a place in `lock`'s queue NOW, for a caller that will await the
    /// guard from a spawned task. Tokio's mutex is fair in first-poll order,
    /// and a spawned task is first polled whenever the runtime gets to it, so
    /// polling once here makes call order the acquisition order.
    pub(crate) fn enqueue(lock: Arc<tokio::sync::Mutex<()>>) -> Self {
        // `unconstrained`: tokio's `Acquire::poll` checks the coop budget
        // before the semaphore, so a spent budget would report Pending with
        // no waiter registered — queued in name, last in line in fact.
        let mut acquire = Box::pin(tokio::task::coop::unconstrained(lock.lock_owned()));
        let mut cx = std::task::Context::from_waker(std::task::Waker::noop());
        match acquire.as_mut().poll(&mut cx) {
            std::task::Poll::Ready(guard) => SessionLockWait::Held(guard),
            std::task::Poll::Pending => SessionLockWait::Queued(acquire),
        }
    }

    pub async fn guard(self) -> tokio::sync::OwnedMutexGuard<()> {
        match self {
            SessionLockWait::Held(guard) => guard,
            SessionLockWait::Queued(acquire) => acquire.await,
        }
    }
}

/// A connection's per-session slot. `AwaitingSeed` covers the window a
/// `session/resume` spends awaiting its snapshot: a live revision racing that
/// await has nowhere seeded to diff against yet, so its item snapshot is
/// buffered — a later revision merges into the one already waiting
/// (`fanout.rs::buffer_op`) — instead of diffed and instead of dropped.
/// Everything else raised in the window (raw frames, turn lifecycle, usage,
/// retry markers) buffers alongside it in arrival order, or it would either
/// reach the client ahead of the replay it predates or vanish with the window.
/// `reset_session` drains the lot once the stream is seeded.
pub(crate) enum SessionSlot {
    Live(SessionStream),
    AwaitingSeed { pending: Vec<StreamOp> },
}
