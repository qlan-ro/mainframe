use super::*;

impl std::fmt::Debug for ChatSurfaceEvent {
    /// Every field formats directly except `DisplayRevision.delta`, whose
    /// `DisplaySnapshot` handle has no `Debug` impl to borrow (it is foreign
    /// to this crate) — printed as its own `full`/`len`/`changes`/`stats`
    /// instead of the opaque handle.
    #[expect(
        clippy::too_many_lines,
        reason = "exhaustive debug formatting table for chat surface events"
    )]
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::TurnAccepted { chat_id } => f
                .debug_struct("TurnAccepted")
                .field("chat_id", chat_id)
                .finish(),
            Self::ForegroundResumed { chat_id } => f
                .debug_struct("ForegroundResumed")
                .field("chat_id", chat_id)
                .finish(),
            Self::TurnStarted {
                chat_id,
                started_at_ms,
            } => f
                .debug_struct("TurnStarted")
                .field("chat_id", chat_id)
                .field("started_at_ms", started_at_ms)
                .finish(),
            Self::TurnFinished {
                chat_id,
                stop_reason,
            } => f
                .debug_struct("TurnFinished")
                .field("chat_id", chat_id)
                .field("stop_reason", stop_reason)
                .finish(),
            Self::DisplayRevision {
                chat_id,
                delta,
                streaming,
            } => f
                .debug_struct("DisplayRevision")
                .field("chat_id", chat_id)
                .field("delta.full", &delta.full)
                .field("delta.len", &delta.len)
                .field("delta.changes", &delta.changes)
                .field("delta.stats", &delta.stats)
                .field("streaming", streaming)
                .finish(),
            Self::GateRaised {
                chat_id,
                request,
                background,
            } => f
                .debug_struct("GateRaised")
                .field("chat_id", chat_id)
                .field("request", request)
                .field("background", background)
                .finish(),
            Self::GateResolved {
                chat_id,
                request_id,
            } => f
                .debug_struct("GateResolved")
                .field("chat_id", chat_id)
                .field("request_id", request_id)
                .finish(),
            Self::Retry {
                chat_id,
                attempt,
                reason,
            } => f
                .debug_struct("Retry")
                .field("chat_id", chat_id)
                .field("attempt", attempt)
                .field("reason", reason)
                .finish(),
            Self::Compaction { chat_id, phase } => f
                .debug_struct("Compaction")
                .field("chat_id", chat_id)
                .field("phase", phase)
                .finish(),
            Self::Notice { chat_id, notice } => f
                .debug_struct("Notice")
                .field("chat_id", chat_id)
                .field("notice", notice)
                .finish(),
            Self::TranscriptCleared { chat_id } => f
                .debug_struct("TranscriptCleared")
                .field("chat_id", chat_id)
                .finish(),
            Self::Resync { chat_id } => f.debug_struct("Resync").field("chat_id", chat_id).finish(),
            Self::QueueChanged { chat_id, refs } => f
                .debug_struct("QueueChanged")
                .field("chat_id", chat_id)
                .field("refs", refs)
                .finish(),
            Self::Usage { chat_id, usage } => f
                .debug_struct("Usage")
                .field("chat_id", chat_id)
                .field("usage", usage)
                .finish(),
            Self::DisplayReleased { chat_id } => f
                .debug_struct("DisplayReleased")
                .field("chat_id", chat_id)
                .finish(),
            Self::ChatEnded { chat_id } => f
                .debug_struct("ChatEnded")
                .field("chat_id", chat_id)
                .finish(),
            Self::TitleChanged { chat_id, title } => f
                .debug_struct("TitleChanged")
                .field("chat_id", chat_id)
                .field("title", title)
                .finish(),
            Self::TodosChanged { chat_id, todos } => f
                .debug_struct("TodosChanged")
                .field("chat_id", chat_id)
                .field("todos", todos)
                .finish(),
            Self::CommandsChanged { chat_id } => f
                .debug_struct("CommandsChanged")
                .field("chat_id", chat_id)
                .finish(),
            Self::AdapterChanged {
                chat_id,
                adapter_id,
            } => f
                .debug_struct("AdapterChanged")
                .field("chat_id", chat_id)
                .field("adapter_id", adapter_id)
                .finish(),
        }
    }
}
