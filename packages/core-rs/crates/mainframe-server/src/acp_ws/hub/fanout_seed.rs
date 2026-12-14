//! What a completing `session/resume` hands `FacadeHub::reset_session`.

use std::collections::HashSet;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use mainframe_acp::EncodedItem;
use mainframe_acp::stream::SessionStream;
use mainframe_types::acp::jsonrpc::JsonRpcResponse;

use crate::acp_ws::facade_conn::FacadeConnection;

pub type AfterReply<'a> = Box<dyn FnOnce(&FacadeConnection) + 'a>;

/// What a completing `session/resume` hands `FacadeHub::reset_session`.
pub struct ResumeSeed<'a> {
    /// The snapshot the stream is re-seeded to, per container (the shape of
    /// `ResumeReplay.containers`), so its container index lines up with the
    /// next live delta's ordinals with no re-flattening.
    pub containers: &'a [Vec<EncodedItem>],
    /// The `session/resume` reply, sent after the replay. A session detached
    /// or ended meanwhile gets `-32002` under the same id instead, so the
    /// client's promise always settles.
    pub reply: &'a JsonRpcResponse,
    /// Set as the reply (or its `-32002`) goes out. Only the follow-up and
    /// the catch-up run behind that send, so a delivery that dies in there
    /// has already settled the client's promise and owes it no second answer.
    pub replied: Arc<AtomicBool>,
    /// Sent right after the reply, before the buffered catch-up: frames ACP
    /// wants behind the reply, such as a redelivered permission request or
    /// the compaction still running.
    pub after_reply: Option<AfterReply<'a>>,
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

impl ResumeSeed<'_> {
    /// The stream a resume leaves live, seeded to the snapshot it replayed.
    pub(in crate::acp_ws::hub) fn stream(
        &self,
        connection: &FacadeConnection,
        chat_id: &str,
        throttle_interval_ms: i64,
    ) -> SessionStream {
        let mut stream = SessionStream::new(throttle_interval_ms);
        stream.set_previews(self.preview_ids.clone());
        stream.set_subagent_preview(self.subagent_preview);
        stream.seed_containers(self.containers);
        if connection.is_windowed_history_opted_in() {
            stream.seed_window(chat_id, self.containers, self.partial_list);
            if let Some(floor) = super::super::history::resume_floor(self.reply) {
                stream.set_history_floor(floor);
            }
        }
        stream
    }
}
