//! What a completing `session/resume` hands `FacadeHub::reset_session`.

use std::collections::HashSet;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use mainframe_acp::EncodedItem;
use mainframe_types::acp::jsonrpc::JsonRpcResponse;

/// What a completing `session/resume` hands `FacadeHub::reset_session`.
pub struct ResumeSeed<'a> {
    /// The snapshot the stream is re-seeded to, per container (the shape of
    /// `ResumeReplay.containers`), so its container index lines up with the
    /// next live delta's ordinals with no re-flattening.
    pub containers: &'a [Vec<EncodedItem>],
    /// The `session/resume` reply, sent ahead of the replay — and sent even
    /// when the session is gone, so the client's promise always settles.
    pub reply: &'a JsonRpcResponse,
    /// Set as `reply` goes out, in whichever arm sends it. The replay and the
    /// catch-up run behind that send, so a delivery that dies in there has
    /// already settled the client's promise and owes it no second answer.
    pub replied: Arc<AtomicBool>,
    /// Set as the `replay_complete` marker goes out, in whichever arm sends
    /// it. `fail_resume` reads this alongside `replied`: a delivery that
    /// replied but died before this was set owes the client its own
    /// `replay_complete { aborted: true }`.
    pub completed: Arc<AtomicBool>,
    /// The rpc id of the gate the replay redelivers on its own, if any.
    pub redelivered_gate: Option<&'a str>,
    /// The tool-call ids the replay sent as result previews
    /// (`ResumeReplay.preview_ids`) — the seeded stream trims the same ids on
    /// every later revision. Empty for a connection that did not opt in.
    pub preview_ids: &'a HashSet<String>,
    /// Turn rows: the seeded stream cuts sub-agent cards on every revision.
    pub subagent_preview: bool,
    /// `containers` came from a partial list (`ResumeReplay.partial_list`):
    /// the stream's window is rebased once the whole transcript is known.
    pub partial_list: bool,
}
