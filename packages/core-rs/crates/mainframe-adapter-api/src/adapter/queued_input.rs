//! What a queued prompt waits for, and the chat's guard around its write.

/// Whether a queued prompt can go to the provider now and start a turn of its
/// own, rather than land inside work the provider is still doing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InputQuiescence {
    /// No turn, background task or follow-up turn is pending.
    Quiet,
    /// The provider is still working. The adapter calls
    /// [`SessionSink::on_quiescent`](crate::SessionSink::on_quiescent) once
    /// that work settles.
    Busy,
    /// Only a follow-up turn the provider may still start is pending; check
    /// again after this long.
    Settling(std::time::Duration),
}

/// The chat's checks around writing one queued prompt. When the prompt's line
/// comes up, the adapter's writer runs [`prepare`](Self::prepare) once, then
/// [`admit`](Self::admit) immediately before the first byte goes to the
/// provider, then [`committed`](Self::committed) once that byte went.
///
/// The final check is only as current as the adapter's view: a turn the
/// provider started but has not reported yet (its event still in the stdout
/// pipe) cannot stop the write. Only the provider admitting the prompt itself
/// could close that gap.
pub trait QueuedWriteGuard: Send {
    /// Queue bookkeeping (storage reads, the pause state). `false` keeps the
    /// prompt unwritten; the guard has already settled it.
    fn prepare(&mut self) -> bool;
    /// The final check, given the adapter's own [`InputQuiescence`] as of now,
    /// read without holding a lock the guard could need. It runs again each
    /// time the write waited for room in the pipe, so admitting must be cheap.
    /// `false` keeps the prompt unwritten and returns it to Pending; the
    /// adapter calls nothing further.
    fn admit(&mut self, quiescence: InputQuiescence) -> bool;
    /// The prompt's first byte reached the provider.
    fn committed(&mut self);
}

/// A guard with no bookkeeping: the closure is the final check.
impl<F: FnMut(InputQuiescence) -> bool + Send> QueuedWriteGuard for F {
    fn prepare(&mut self) -> bool {
        true
    }
    fn admit(&mut self, quiescence: InputQuiescence) -> bool {
        self(quiescence)
    }
    fn committed(&mut self) {}
}

pub type QueuedWriteCheck = Box<dyn QueuedWriteGuard>;
