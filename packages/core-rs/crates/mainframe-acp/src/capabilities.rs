//! Mainframe's `_mainframe.dev` capability advertisement, riding `initialize`'s
//! response `capabilities._meta`, plus the extension notification builders.
//! Every value is fixture-pinned in `mainframe-types`'
//! `extensions.capabilities.json` / `initialize.response.json` /
//! `heartbeat.notification.json` — this module only assembles them.

use mainframe_types::acp::extensions::{
    CompactionParams, CompactionWirePhase, CursorParams, GateResolvedParams, HeartbeatParams,
    MainframeCapabilities, QueueStateParams, ResyncParams, RetryStatusParams, RevisionCursor,
    TranscriptClearedParams, attempt_fraction,
};
use mainframe_types::acp::jsonrpc::JsonRpcNotification;
use mainframe_types::chat::QueuedMessageRef;

use crate::rpc;

/// Production default heartbeat cadence, matching the vendored fixtures
/// (`heartbeat.notification.json`'s sibling `initialize.response.json`
/// advertises `heartbeatIntervalMs: 15000`). Callers that need a tighter
/// cadence (integration tests) configure it explicitly rather than relying
/// on this constant.
pub const DEFAULT_HEARTBEAT_INTERVAL_MS: u64 = 15_000;

/// The daemon's `_mainframe.dev` capability set, parameterized on the
/// heartbeat cadence actually in force so a shortened test cadence is
/// truthfully advertised rather than echoing the production constant.
pub fn mainframe_capabilities(heartbeat_interval_ms: u64) -> MainframeCapabilities {
    MainframeCapabilities {
        rich_permission_answers: Some(true),
        // Snapshots and drafts only: a held prompt's reply still waits for insertion.
        queued_prompts: Some(true),
        retry_markers: Some(true),
        heartbeat_interval_ms: Some(heartbeat_interval_ms as i64),
        item_creation_markers: Some(true),
        authoritative_item_streaming: Some(true),
        // A connection that opts in via `REVISION_CURSORS_OPT_IN_KEY` gets
        // cursor meta and `_mainframe.dev/cursor` notifications; one that does
        // not keeps today's item-cursor-only wire regardless of this flag.
        revision_cursors: Some(true),
        // A connection that opts in via `REPLAY_RESULT_PREVIEWS_OPT_IN_KEY`
        // gets old tool results as previews on a full replay; one that does not
        // keeps full results.
        replay_result_previews: Some(true),
        // A connection that opts in via `COMPRESSED_REPLAY_OPT_IN_KEY` gets its
        // resume replays as `_mainframe.dev/replay_batch` frames; one that does
        // not keeps the per-update replay.
        compressed_replay: Some(true),
        windowed_history: Some(true),
        history_search: Some(true),
        history_around: Some(true),
        history_around_descendants: Some(true),
        history_trim: Some(true),
        lazy_tool_images: Some(true),
        // A connection that opts in via `BINARY_HISTORY_FRAMES_OPT_IN_KEY` gets
        // history responses with their batches as binary frames.
        binary_history_frames: Some(true),
        // Advertised only in the reply to an `initialize` that opted in
        // (`TURN_ROWS_OPT_IN_KEY`), so a client that did not ask never sees it.
        turn_rows: None,
        gate_resolved: Some(true),
        compaction_progress: Some(true),
        resync: Some(true),
        transcript_cleared: Some(true),
    }
}

/// The `_mainframe.dev/cursor` notification: the replay boundary a reconnecting
/// client now holds every change through — rides the per-session throttle FIFO
/// after the frames of the display revision it describes
/// (`ThrottledFrame::Cursor`), and is built only for a connection that opted
/// in.
pub fn cursor_notification(session_id: &str, cursor: &RevisionCursor) -> JsonRpcNotification {
    rpc::notification(
        "_mainframe.dev/cursor",
        CursorParams {
            session_id: session_id.to_string(),
            epoch: cursor.epoch.clone(),
            revision: cursor.revision,
        },
    )
}

/// The `_mainframe.dev/heartbeat` notification: `sequence` lets a client
/// detect a gap (a jump larger than one) and resume instead of heuristically
/// refetching.
pub fn heartbeat_notification(sequence: u64) -> JsonRpcNotification {
    rpc::notification("_mainframe.dev/heartbeat", HeartbeatParams { sequence })
}

/// The `_mainframe.dev/gate_resolved` notification: sent to every attached
/// connection still holding a pending gate when it resolves elsewhere, so the
/// client clears it immediately instead of on its next resume. `rpc_id` is the
/// string form of the gate's `session/request_permission` JSON-RPC id
/// (`gate-{requestId}`) — exactly what the client keyed the pending gate under.
pub fn gate_resolved_notification(session_id: &str, rpc_id: &str) -> JsonRpcNotification {
    rpc::notification(
        "_mainframe.dev/gate_resolved",
        GateResolvedParams {
            session_id: session_id.to_string(),
            request_id: rpc_id.to_string(),
        },
    )
}

/// The `_mainframe.dev/compaction` notification: live compaction progress
/// (`started`/`done`) for every connection attached to the session — the
/// facade successor to the legacy `chat.compacting`/`chat.compactDone` pair.
pub fn compaction_notification(
    session_id: &str,
    phase: CompactionWirePhase,
) -> JsonRpcNotification {
    rpc::notification(
        "_mainframe.dev/compaction",
        CompactionParams {
            session_id: session_id.to_string(),
            phase,
        },
    )
}

/// The `_mainframe.dev/retry_status` notification: a provider call is being
/// retried. `maxAttempts` is set only when the reason's first `N/M` names this
/// very attempt (Codex's `Reconnecting... 2/5`), so a reason that merely
/// contains an unrelated fraction never invents a maximum.
pub fn retry_status_notification(
    session_id: &str,
    attempt: i64,
    reason: Option<&str>,
) -> JsonRpcNotification {
    let max_attempts = reason
        .and_then(attempt_fraction)
        .filter(|(n, _)| *n == attempt)
        .map(|(_, m)| m);
    rpc::notification(
        "_mainframe.dev/retry_status",
        RetryStatusParams {
            session_id: session_id.to_string(),
            attempt,
            max_attempts,
            reason: reason.map(str::to_string),
        },
    )
}

/// The `_mainframe.dev/transcript_cleared` notification: the server wiped
/// the session's transcript (plan-mode clear-context); attached clients
/// re-resume to converge — the facade successor to `messages.cleared`.
pub fn transcript_cleared_notification(session_id: &str) -> JsonRpcNotification {
    rpc::notification(
        "_mainframe.dev/transcript_cleared",
        TranscriptClearedParams {
            session_id: session_id.to_string(),
        },
    )
}

/// The `_mainframe.dev/queue_state` notification: the session's full
/// queued-prompt snapshot, pushed on every queue change and after a resume
/// (sent even when empty, so a reconnect clears stale queued turns).
pub fn queue_state_notification(
    session_id: &str,
    refs: Vec<QueuedMessageRef>,
) -> JsonRpcNotification {
    rpc::notification(
        "_mainframe.dev/queue_state",
        QueueStateParams {
            session_id: session_id.to_string(),
            refs,
        },
    )
}

/// The `_mainframe.dev/resync` notification: the daemon's view of the chat
/// diverged from what an attached client may hold — `do_load_chat` rebuilt the
/// cache from the transcript and the result changed, or a resume delivery
/// failed after its reply — so the client re-resumes, with no reducer wipe,
/// unlike `transcript_cleared`. Cache retention alone never raises it.
pub fn resync_notification(session_id: &str) -> JsonRpcNotification {
    rpc::notification(
        "_mainframe.dev/resync",
        ResyncParams {
            session_id: session_id.to_string(),
        },
    )
}

#[cfg(test)]
#[path = "capabilities_tests.rs"]
mod tests;
