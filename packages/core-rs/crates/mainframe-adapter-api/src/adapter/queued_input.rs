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

pub use mainframe_runtime::process::FirstWrite;

/// The chat's final check on one queued prompt. When the prompt's line comes
/// up, the adapter's writer reads its own [`InputQuiescence`] under the lock
/// its provider events take and calls [`admit`](Self::admit) while still
/// holding that lock. If the check passes, the guard makes the write's first
/// nonblocking attempt itself, so no provider event and no Cancel, Send now
/// or Stop can land between the check and the line's first bytes.
///
/// That guarantee holds on Unix, where the first write lands in the pipe
/// itself. Off Unix, Tokio buffers child stdin in process, so the writer is
/// best effort there: the check passes, then the line is written after the
/// locks are released (`mainframe_runtime::process::gated_writer`).
///
/// Two limits remain, both outside what the daemon can see:
///
/// - A turn the provider started but has not reported yet (its event still in
///   the stdout pipe) cannot stop the write. Only the provider admitting the
///   prompt itself could close that gap.
/// - When the pipe takes only part of the line, the rest goes out once the
///   provider reads again, whatever started meanwhile. A pipe with no room at
///   all writes nothing: the locks are released, and the check runs again
///   once there is room.
pub trait QueuedWriteGuard: Send {
    fn waits_only_for_turn(&self) -> bool {
        false
    }

    /// The check and the first write attempt, as one step: the row still
    /// exists and was not cancelled, the queue is not paused, and the
    /// provider is quiet (or the user chose Send now). Only then does the
    /// guard call `write`, once. Cancel, Send now and Stop take the same chat
    /// lock, so none of them can land between the check and the attempt.
    ///
    /// - Not calling `write` keeps the prompt unwritten (the guard has put it
    ///   back or dropped it) and ends the line.
    /// - [`FirstWrite::Accepted`]: the first bytes went in, and the guard records it.
    /// - [`FirstWrite::Full`]: nothing went out and nothing is recorded; the
    ///   writer calls `admit` again once the pipe has room.
    /// - [`FirstWrite::Failed`]: nothing went out; the guard puts the prompt
    ///   back to Pending.
    ///
    /// The adapter holds its provider event lock throughout, so `admit` does
    /// no I/O: an incoming turn-start event would wait on it.
    fn admit(&mut self, quiescence: InputQuiescence, write: &mut dyn FnMut() -> FirstWrite);
    /// Runs after every [`admit`](Self::admit), once the adapter released
    /// the lock its provider events take. The guard's storage work, such as
    /// putting a refused prompt back to Pending, happens here.
    fn released(&mut self) {}
    /// The complete line went in. Runs after the adapter released its
    /// lock; it only records the commit.
    fn committed(&mut self) {}
}

/// A guard with no bookkeeping: the closure is the final check.
impl<F: FnMut(InputQuiescence) -> bool + Send> QueuedWriteGuard for F {
    fn admit(&mut self, quiescence: InputQuiescence, write: &mut dyn FnMut() -> FirstWrite) {
        if self(quiescence) {
            write();
        }
    }
}

pub type QueuedWriteCheck = Box<dyn QueuedWriteGuard>;
