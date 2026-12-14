use super::*;

impl PartialEq for ChatSurfaceEvent {
    /// Manual, since the derive is unavailable: every variant compares its
    /// fields directly except `DisplayRevision.delta`, whose `DisplaySnapshot`
    /// handle has no `PartialEq` to borrow — compared by `full`/`len`/`changes`
    /// (the delta's actual content) instead, same as the manual `Debug` impl
    /// reads it.
    #[expect(
        clippy::too_many_lines,
        reason = "exhaustive equality table for chat surface events"
    )]
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::TurnAccepted { chat_id: a }, Self::TurnAccepted { chat_id: b }) => a == b,
            (Self::ForegroundResumed { chat_id: a }, Self::ForegroundResumed { chat_id: b }) => {
                a == b
            }
            (
                Self::TurnStarted {
                    chat_id: a,
                    started_at_ms: sa,
                },
                Self::TurnStarted {
                    chat_id: b,
                    started_at_ms: sb,
                },
            ) => a == b && sa == sb,
            (
                Self::TurnFinished {
                    chat_id: a,
                    stop_reason: ra,
                },
                Self::TurnFinished {
                    chat_id: b,
                    stop_reason: rb,
                },
            ) => a == b && ra == rb,
            (
                Self::DisplayRevision {
                    chat_id: a,
                    delta: da,
                    streaming: sa,
                },
                Self::DisplayRevision {
                    chat_id: b,
                    delta: db,
                    streaming: sb,
                },
            ) => {
                a == b
                    && sa == sb
                    && da.full == db.full
                    && da.len == db.len
                    && da.changes == db.changes
            }
            (
                Self::GateRaised {
                    chat_id: a,
                    request: ra,
                    background: ba,
                },
                Self::GateRaised {
                    chat_id: b,
                    request: rb,
                    background: bb,
                },
            ) => a == b && ra == rb && ba == bb,
            (
                Self::GateResolved {
                    chat_id: a,
                    request_id: ra,
                },
                Self::GateResolved {
                    chat_id: b,
                    request_id: rb,
                },
            ) => a == b && ra == rb,
            (
                Self::Retry {
                    chat_id: a,
                    attempt: aa,
                    reason: ra,
                },
                Self::Retry {
                    chat_id: b,
                    attempt: ab,
                    reason: rb,
                },
            ) => a == b && aa == ab && ra == rb,
            (
                Self::Compaction {
                    chat_id: a,
                    phase: pa,
                },
                Self::Compaction {
                    chat_id: b,
                    phase: pb,
                },
            ) => a == b && pa == pb,
            (
                Self::Notice {
                    chat_id: a,
                    notice: na,
                },
                Self::Notice {
                    chat_id: b,
                    notice: nb,
                },
            ) => a == b && na == nb,
            (Self::TranscriptCleared { chat_id: a }, Self::TranscriptCleared { chat_id: b }) => {
                a == b
            }
            (Self::Resync { chat_id: a }, Self::Resync { chat_id: b }) => a == b,
            (
                Self::QueueChanged {
                    chat_id: a,
                    refs: ra,
                },
                Self::QueueChanged {
                    chat_id: b,
                    refs: rb,
                },
            ) => a == b && ra == rb,
            (
                Self::Usage {
                    chat_id: a,
                    usage: ua,
                },
                Self::Usage {
                    chat_id: b,
                    usage: ub,
                },
            ) => a == b && ua == ub,
            (Self::ChatEnded { chat_id: a }, Self::ChatEnded { chat_id: b }) => a == b,
            (
                Self::TitleChanged {
                    chat_id: a,
                    title: ta,
                },
                Self::TitleChanged {
                    chat_id: b,
                    title: tb,
                },
            ) => a == b && ta == tb,
            (Self::DisplayReleased { chat_id: a }, Self::DisplayReleased { chat_id: b }) => a == b,
            (
                Self::TodosChanged {
                    chat_id: a,
                    todos: ta,
                },
                Self::TodosChanged {
                    chat_id: b,
                    todos: tb,
                },
            ) => a == b && ta == tb,
            (Self::CommandsChanged { chat_id: a }, Self::CommandsChanged { chat_id: b }) => a == b,
            (
                Self::AdapterChanged {
                    chat_id: a,
                    adapter_id: ia,
                },
                Self::AdapterChanged {
                    chat_id: b,
                    adapter_id: ib,
                },
            ) => a == b && ia == ib,
            _ => false,
        }
    }
}
