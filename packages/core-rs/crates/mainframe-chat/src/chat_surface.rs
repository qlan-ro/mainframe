//! The chat-surface observer seam: turn lifecycle, display revisions, gates,
//! retry, compaction, and usage — the events the `DaemonEvent` stream cannot
//! express (it has no turn/retry/version variants). The ACP facade hub in
//! `mainframe-server` implements [`ChatSurface`]; every display revision
//! reaches clients through this seam (`event_handler/display_emission.rs`).
//!
//! Injection follows `ChatManager::attach_self`'s `OnceLock` pattern:
//! constructor injection rather than another defaulted `ChatManagerDeps`
//! method, which an existing deps impl would inherit silently. A
//! `ChatManager`/`EventHandler` built with no surface attached is a no-op,
//! not a compile-time obligation on every existing deps impl.

use std::sync::Arc;

use mainframe_display::DisplayDelta;
use mainframe_types::adapter::{ContextUsage, ControlRequest};
use mainframe_types::chat::{QueuedMessageRef, TodoItem};
use mainframe_types::display::StreamingLeafKind;

/// One context compaction's lifecycle. `id` names the compaction from its
/// start, and the boundary marker that completes it carries the same id. Only
/// `Completed` confirms a change to the transcript.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CompactionPhase {
    Started {
        id: String,
    },
    /// The boundary landed. `id` is the started compaction it completes; `None`
    /// when no start was reported, and the marker then names itself.
    Completed {
        id: Option<String>,
    },
    /// It ended without a boundary.
    Ended {
        id: String,
        end: CompactionEnd,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CompactionEnd {
    Failed,
    Cancelled,
}

/// Why a turn ended. `Error` covers both an adapter-reported failure
/// (`on_result`'s `is_error`) and the adapter process dying mid-turn
/// (`on_exit` while the turn was still working).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TurnStopReason {
    Completed,
    Cancelled,
    Error,
    /// The turn is over, but not how it ended: a run found stale.
    Unknown,
}

/// One chat-surface event. `chat_id` is on every variant so a single
/// implementation can multiplex sessions without a second dispatch layer.
#[derive(Debug, Clone, PartialEq)]
pub enum ChatSurfaceEvent {
    /// The manager accepted a prompt — immediately for a free chat, or
    /// enqueued behind an in-flight turn. Distinct from `TurnStarted`: an
    /// accepted-but-queued prompt has no turn running yet.
    TurnAccepted {
        chat_id: String,
    },
    /// The turn this prompt belongs to began running against the adapter.
    /// `started_at_ms` is the daemon's recorded start of the turn (epoch ms),
    /// stable across re-announcements; `None` when the chat has no live cell.
    TurnStarted {
        chat_id: String,
        started_at_ms: Option<i64>,
    },
    TurnFinished {
        chat_id: String,
        stop_reason: TurnStopReason,
    },
    /// The container-level delta the chat's projector computed for this
    /// revision — the canonical encoder reads only `delta.changes`; a consumer
    /// that has no baseline yet (unseeded) falls back to
    /// `delta.snapshot.materialize`. `streaming` names the leaf kind the
    /// partial-message overlay currently backs, when `DisplayFeed` finds
    /// one still open on the last container; `None` outside a live partial,
    /// including every resume replay (no overlay in a snapshot).
    DisplayRevision {
        chat_id: String,
        delta: DisplayDelta,
        streaming: Option<StreamingLeafKind>,
    },
    /// `background`: the request comes from work that runs apart from the
    /// turn, so the turn does not wait on it.
    GateRaised {
        chat_id: String,
        request: ControlRequest,
        background: bool,
    },
    GateResolved {
        chat_id: String,
        request_id: String,
    },
    /// The running turn waits on no gate any more: the last one it waited on
    /// was answered or withdrawn, and any request still open belongs to
    /// background work. A Stop, the turn's end or the session's exit settles
    /// gates without it.
    ForegroundResumed {
        chat_id: String,
    },
    /// The CLI's `api_error` retry; `reason` is the adapter's raw error text,
    /// not a categorized taxonomy.
    Retry {
        chat_id: String,
        attempt: i64,
        reason: Option<String>,
    },
    Compaction {
        chat_id: String,
        phase: CompactionPhase,
    },
    /// Live, informational and never history: dropped when nobody is attached.
    Notice {
        chat_id: String,
        notice: mainframe_types::acp::update::Notice,
    },
    /// The transcript was wiped server-side (plan-mode clear-context). A
    /// facade client re-resumes to converge its accumulator.
    TranscriptCleared {
        chat_id: String,
    },
    /// The chat's cache was rebuilt from the transcript under ids an attached
    /// session may not hold (`do_load_chat`'s reload of an offloaded or
    /// cold-opened chat, or a failed resume delivery). The client re-resumes
    /// to converge its accumulator rather than diff old ids against new ones.
    Resync {
        chat_id: String,
    },
    /// The chat's queued-prompt set changed (enqueue, dequeue, cancel, or
    /// wholesale clear). Always the FULL current snapshot — never a delta —
    /// so observers cannot accumulate ordering bugs.
    QueueChanged {
        chat_id: String,
        refs: Vec<QueuedMessageRef>,
    },
    Usage {
        chat_id: String,
        usage: ContextUsage,
    },
    /// The chat was torn down — archived, ended, or removed with its project.
    /// Observers drop every per-chat bookkeeping they hold (the facade hub's
    /// gate registry and per-connection session state), which nothing else
    /// ever clears.
    ChatEnded {
        chat_id: String,
    },
    /// The provider replaced the chat's step list; an empty list clears it.
    TodosChanged {
        chat_id: String,
        todos: Vec<TodoItem>,
    },
    /// The chat's stored title changed: a rename, or a title Mainframe
    /// derived or generated.
    TitleChanged {
        chat_id: String,
        title: String,
    },
    /// The chat's derived display state was dropped (the idle display
    /// release, or the idle offload). Observers drop what they derived for it
    /// (the facade hub's revision log); a later resume rebuilds it.
    DisplayReleased {
        chat_id: String,
    },
    /// The session's runtime advertised a different set of slash commands.
    CommandsChanged {
        chat_id: String,
    },
    /// The chat now runs on `adapter_id`, already stored: from here on its
    /// session belongs to that adapter's profile alone.
    AdapterChanged {
        chat_id: String,
        adapter_id: String,
    },
}

impl ChatSurfaceEvent {
    /// The chat whose earlier display updates must reach the surface before
    /// this event. `None` for one that says nothing about the transcript, and
    /// for a display update itself.
    pub(crate) fn follows_display(&self) -> Option<&str> {
        match self {
            Self::DisplayRevision { .. }
            | Self::Usage { .. }
            | Self::Notice { .. }
            | Self::TodosChanged { .. }
            | Self::TitleChanged { .. }
            | Self::CommandsChanged { .. }
            | Self::AdapterChanged { .. } => None,
            Self::TurnAccepted { chat_id }
            | Self::TurnStarted { chat_id, .. }
            | Self::TurnFinished { chat_id, .. }
            | Self::GateRaised { chat_id, .. }
            | Self::GateResolved { chat_id, .. }
            | Self::ForegroundResumed { chat_id }
            | Self::Retry { chat_id, .. }
            | Self::Compaction { chat_id, .. }
            | Self::TranscriptCleared { chat_id }
            | Self::Resync { chat_id }
            | Self::QueueChanged { chat_id, .. }
            | Self::ChatEnded { chat_id }
            | Self::DisplayReleased { chat_id } => Some(chat_id),
        }
    }
}

/// The observer trait itself. `Send + Sync` so it can be stored behind an
/// `Arc` and called from the session sink's stdout-reader task, same as
/// `SessionSink` (`mainframe-adapter-api::adapter` module doc).
pub trait ChatSurface: Send + Sync {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent);
}

/// Blanket no-op so `Option<Arc<dyn ChatSurface>>::None` and an attached
/// surface share one call site (`notify` below) instead of an `if let` at
/// every emit call.
pub(crate) fn notify(surface: Option<&Arc<dyn ChatSurface>>, event: ChatSurfaceEvent) {
    if let Some(surface) = surface {
        surface.on_chat_surface_event(event);
    }
}
