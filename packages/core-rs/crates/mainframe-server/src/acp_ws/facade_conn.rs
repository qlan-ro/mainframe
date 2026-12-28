//! One attached `/acp/{profile}` connection: the outbound frame channel its
//! socket loop drains, per-session stream state, and gates delivered but not
//! yet answered.

use mainframe_types::sync::LockExt as _;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use mainframe_acp::{ClientOptions, GateKind, ThrottledFrame, gate_request_id};
use mainframe_types::acp::jsonrpc::{JsonRpcRequest, RequestId};
use mainframe_types::acp::update::SessionUpdate;
use mainframe_types::adapter::ControlRequest;
use tokio::sync::mpsc;
use tracing::warn;

use super::session_config::ConfigFeed;

mod capabilities;
mod children;
mod delivery;
mod membership;
pub(super) use delivery::RowReplay;
mod settled;
use settled::SettledGates;
mod slots;
pub(super) use slots::{LazyFullEncoding, SessionSlot, StreamOp};
pub use slots::{PendingGate, SessionLockWait};

pub struct FacadeConnection {
    pub profile: String,
    tx: mpsc::UnboundedSender<String>,
    /// Binary history frames, drained by the same socket loop as `tx`. The
    /// receiver is taken once by that loop (`take_binary_frames`).
    binary_tx: mpsc::UnboundedSender<Vec<u8>>,
    binary_rx: Mutex<Option<mpsc::UnboundedReceiver<Vec<u8>>>>,
    sessions: Mutex<HashMap<String, SessionSlot>>,
    pending_gates: Mutex<HashMap<String, PendingGate>>,
    settled: SettledGates,
    /// Set by the first successful `initialize`.
    negotiated: AtomicBool,
    /// Set by the first request after `initialize`; a later `initialize` is
    /// then an invalid request.
    sealed: AtomicBool,
    /// The extensions the latest successful `initialize` opted into.
    options: Mutex<ClientOptions>,
    /// Sessions a `session/new` or `session/resume` reply made active here,
    /// until `session/close`, a detach or the chat's end.
    active: Mutex<HashSet<String>>,
    /// One `tokio::sync::Mutex` per session, held for the duration of a spawned
    /// `session/prompt`. Serializes concurrent prompts for the SAME session —
    /// queue position and the queue's tail ordering both depend on which of two
    /// concurrent prompts enqueues first — while leaving different sessions
    /// free to run their prompts in parallel.
    prompt_locks: mainframe_runtime::sync::KeyedMutex,
    /// Consecutive failed `session/resume` deliveries per session. NOT
    /// reclaimed by `forget_chat`: the failure path detaches the session
    /// itself, and reclaiming there would reset the very count that stops a
    /// resync/retry loop.
    resume_failures: Mutex<HashMap<String, u32>>,
    /// The config options each active session last received here.
    config: ConfigFeed,
    /// Each root session's children as this connection was told of them.
    children: Mutex<HashMap<String, mainframe_acp::children::ChildProjection>>,
    /// The profile's provider reports its background work.
    reports_background: AtomicBool,
}

impl FacadeConnection {
    pub(super) fn new(profile: String, tx: mpsc::UnboundedSender<String>) -> Self {
        let (binary_tx, binary_rx) = mpsc::unbounded_channel();
        Self {
            profile,
            tx,
            binary_tx,
            binary_rx: Mutex::new(Some(binary_rx)),
            sessions: Mutex::new(HashMap::new()),
            pending_gates: Mutex::new(HashMap::new()),
            settled: SettledGates::default(),
            negotiated: AtomicBool::new(false),
            sealed: AtomicBool::new(false),
            options: Mutex::new(ClientOptions::default()),
            active: Mutex::new(HashSet::new()),
            prompt_locks: mainframe_runtime::sync::KeyedMutex::default(),
            resume_failures: Mutex::new(HashMap::new()),
            config: ConfigFeed::default(),
            children: Mutex::new(HashMap::new()),
            reports_background: AtomicBool::new(false),
        }
    }

    /// Take a place in this session's lock queue NOW, on the socket loop, so
    /// arrival order is acquisition order ([`SessionLockWait::enqueue`]).
    pub(crate) fn enqueue_prompt_lock(&self, session_id: &str) -> SessionLockWait {
        SessionLockWait::enqueue(self.session_prompt_lock(session_id))
    }

    /// Acquire this session's prompt-serialization lock, creating it on
    /// first use. Held by the caller for the lifetime of one spawned prompt
    /// dispatch.
    pub(crate) fn session_prompt_lock(&self, session_id: &str) -> Arc<tokio::sync::Mutex<()>> {
        self.prompt_locks.get(session_id)
    }

    pub(crate) fn config_feed(&self) -> &ConfigFeed {
        &self.config
    }

    /// Count one failed resume for `chat_id` and report how many in a row
    /// that makes — the failure path pushes its recovery notification on the
    /// first only.
    pub(crate) fn record_resume_failure(&self, chat_id: &str) -> u32 {
        let mut failures = self.locked_resume_failures();
        let count = failures.entry(chat_id.to_string()).or_insert(0);
        *count += 1;
        *count
    }

    pub(crate) fn clear_resume_failures(&self, chat_id: &str) {
        self.locked_resume_failures().remove(chat_id);
    }

    fn locked_resume_failures(&self) -> std::sync::MutexGuard<'_, HashMap<String, u32>> {
        self.resume_failures.lock_recover()
    }

    /// Test seam: hold the lock a session attach or resume claim needs, to
    /// stop a registering thread right at its publish.
    #[cfg(test)]
    pub(crate) fn hold_sessions_for_test(&self) -> impl Sized + '_ {
        self.locked_sessions()
    }

    pub(super) fn locked_sessions(
        &self,
    ) -> std::sync::MutexGuard<'_, HashMap<String, SessionSlot>> {
        self.sessions.lock_recover()
    }

    fn locked_gates(&self) -> std::sync::MutexGuard<'_, HashMap<String, PendingGate>> {
        self.pending_gates.lock_recover()
    }

    pub fn is_attached(&self, chat_id: &str) -> bool {
        self.locked_sessions().contains_key(chat_id)
    }

    /// Look at (without consuming) the pending gate a response's id answers.
    /// The answer path keeps the entry until it parses an applicable answer,
    /// so a malformed reply doesn't destroy the client's only chance to
    /// answer the gate.
    pub fn peek_gate(&self, rpc_id: &str) -> Option<PendingGate> {
        self.locked_gates().get(rpc_id).cloned()
    }

    pub fn remove_gate(&self, rpc_id: &str) -> Option<PendingGate> {
        self.locked_gates().remove(rpc_id)
    }

    /// Re-register a gate under its original id after a failed apply — the
    /// answer path already removed it, and a client retry must find the same
    /// rpc_id answerable again. No frame is sent; the client already
    /// has the request.
    pub(crate) fn restore_gate(&self, rpc_id: &str, pending: PendingGate) {
        self.locked_gates().insert(rpc_id.to_string(), pending);
    }

    fn send_frame(&self, payload: String) {
        // A send error means the socket loop is gone; the unregister race is
        // benign — the frame has nowhere to go. /* expected */
        let _ = self.tx.send(payload);
    }

    pub fn send_update(&self, chat_id: &str, mut update: SessionUpdate) {
        if self.is_lazy_tool_images_opted_in() {
            mainframe_acp::tool_images::reference_images(chat_id, &mut update);
        }
        self.send_projected(chat_id, update);
    }

    pub fn send_json<T: serde::Serialize>(&self, frame: &T) {
        match serde_json::to_string(frame) {
            Ok(payload) => self.send_frame(payload),
            Err(err) => warn!(error = %err, "failed to serialize outbound frame"),
        }
    }

    /// Dispatch one throttle-drained frame: an update through the normal
    /// `session/update` envelope, a raw frame as-is, or a revision-
    /// cursor boundary as `_mainframe.dev/cursor` — only for a
    /// connection that opted in. The run-op layer already filters a cursor
    /// out before it ever reaches a non-opted connection's throttle FIFO
    /// (`fanout.rs::run_op`); this check is the second, defensive gate, so
    /// nothing short of that filtering ever reaches the wire for one.
    pub(crate) fn send_throttled(&self, chat_id: &str, frame: ThrottledFrame) {
        match frame {
            ThrottledFrame::Update(update) => self.send_update(chat_id, update),
            ThrottledFrame::Raw(payload) => self.send_request(chat_id, payload),
            // Takes the gates lock under the sessions lock, the order every
            // path that nests the two keeps.
            ThrottledFrame::Gate { rpc_id, payload } => {
                if self.peek_gate(&rpc_id).is_some() {
                    self.send_request(chat_id, payload);
                }
            }
            ThrottledFrame::Work(fact) => self.send_work(chat_id, fact),
            ThrottledFrame::Settled(rpc_id) => self.send_settled(chat_id, &rpc_id),
            ThrottledFrame::Cursor(cursor) => {
                if self.is_revision_cursors_opted_in() {
                    self.send_json(&mainframe_acp::cursor_notification(chat_id, &cursor));
                }
            }
        }
    }

    /// How this connection is sent `request`: a form when it is a question
    /// and the client advertised form elicitation, else a permission request.
    pub(crate) fn present_gate(
        &self,
        chat_id: &str,
        request: &ControlRequest,
    ) -> (GateKind, JsonRpcRequest) {
        mainframe_acp::present_gate(chat_id, request, self.options().elicitation_form)
    }

    /// Remember a delivered gate for answer correlation, without sending
    /// anything — the send is a separate step (`send_throttled`) so the live
    /// raise path can throttle it while registration itself stays
    /// unconditional and immediate.
    pub(crate) fn register_gate(&self, chat_id: &str, request: &ControlRequest, kind: GateKind) {
        self.locked_gates().insert(
            rpc_id_string(&request.request_id),
            PendingGate {
                chat_id: chat_id.to_string(),
                request: request.clone(),
                kind,
            },
        );
    }

    /// Present, register and send a gate immediately — resume redelivery,
    /// which runs inside `reset_session`'s own atomic seed-and-deliver block
    /// and has no throttle to ride.
    pub fn deliver_gate(&self, chat_id: &str, request: &ControlRequest) {
        let (kind, frame) = self.present_gate(chat_id, request);
        self.register_gate(chat_id, request, kind);
        match serde_json::to_string(&frame) {
            Ok(payload) => self.send_request(chat_id, payload),
            Err(err) => warn!(error = %err, "failed to serialize a redelivered gate"),
        }
    }

    /// Tell the client each gate it held is withdrawn: `$/cancel_request`
    /// under the id the gate went out with.
    pub(crate) fn withdraw_gates(&self, gates: Vec<(String, PendingGate)>) {
        for (rpc_id, _) in gates {
            let request_id = RequestId::String(rpc_id);
            self.send_json(&mainframe_acp::rpc::cancel_request_notification(
                &request_id,
            ));
        }
    }
}

/// The map key under which a gate's `session/request_permission` id is
/// remembered — the string form of [`gate_request_id`].
pub fn rpc_id_string(request_id: &str) -> String {
    match gate_request_id(request_id) {
        RequestId::String(s) => s,
        RequestId::Number(n) => n.to_string(),
    }
}

#[cfg(test)]
#[path = "facade_conn_tests.rs"]
mod tests;
