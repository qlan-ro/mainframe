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

/// The chat's final check on one queued prompt. When the prompt's line comes
/// up, the adapter's writer reads its own [`InputQuiescence`] under the lock
/// its provider events take, calls [`admit`](Self::admit) while still holding
/// that lock, and writes the line right after with no wait in between. The
/// write itself is treated as instant.
///
/// Two limits remain, both outside what the daemon can see:
///
/// - A turn the provider started but has not reported yet (its event still in
///   the stdout pipe) cannot stop the write. Only the provider admitting the
///   prompt itself could close that gap.
/// - A write that blocks on a full stdin pipe goes out once the provider reads
///   again, whatever started meanwhile.
pub trait QueuedWriteGuard: Send {
    /// The check and the decision to write, as one step: the row still exists
    /// and was not cancelled, the queue is not paused, and the provider is
    /// quiet (or the user chose Send now). Cancel, Send now and Stop take the
    /// same chat lock, so none of them can land between this check and the
    /// write. `false` keeps the prompt unwritten (the guard has already put it
    /// back or dropped it), and the adapter calls nothing further.
    fn admit(&mut self, quiescence: InputQuiescence) -> bool;
    /// The line went to the writer. Runs after the adapter released its lock;
    /// it only records the commit and never stops the write.
    fn committed(&mut self) {}
}

/// A guard with no bookkeeping: the closure is the final check.
impl<F: FnMut(InputQuiescence) -> bool + Send> QueuedWriteGuard for F {
    fn admit(&mut self, quiescence: InputQuiescence) -> bool {
        self(quiescence)
    }
}

pub type QueuedWriteCheck = Box<dyn QueuedWriteGuard>;
