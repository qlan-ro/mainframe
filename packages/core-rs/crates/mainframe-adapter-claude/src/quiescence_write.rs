//! The stdin writer's final check for a queued prompt's line, run against
//! the tracker in `quiescence.rs`.

use std::sync::{Arc, Mutex};
use std::time::Instant;

use mainframe_adapter_api::adapter::{FirstWrite, QueuedWriteCheck};
use mainframe_runtime::process::{LineAdmission, WriteGate};
use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use super::Quiescence;

/// The stdin writer's admission for one line. A queued prompt's line is
/// gated by its guard: the final check runs with the CLI's quiescence while
/// the tracker stays locked, and the line's first bytes are written inside
/// that check, so no stdout event lands between the check and the write.
/// Other lines always pass.
///
/// Two limits remain (see `QueuedWriteGuard`): a turn whose events the CLI
/// has emitted but stdout has not delivered yet is not seen, and the rest of
/// a line the pipe took only in part goes out once the CLI reads again.
pub(crate) fn admit_line(
    guards: &crate::session::QueuedWriteGuards,
    quiescence: &Arc<Mutex<Quiescence>>,
    line: &[u8],
) -> LineAdmission {
    let mut pending = guards.lock_recover();
    if pending.is_empty() {
        return LineAdmission::Write;
    }
    let guard = serde_json::from_slice::<Value>(line)
        .ok()
        .and_then(|payload| {
            let uuid = payload.get("uuid")?.as_str()?.to_owned();
            Some((pending.remove(&uuid)?, uuid))
        });
    drop(pending);
    match guard {
        Some((guard, uuid)) => LineAdmission::Gated(Box::new(QueuedLine {
            tracker: Arc::clone(quiescence),
            guard,
            uuid,
        })),
        None => LineAdmission::Write,
    }
}

/// A queued prompt's line on its way to stdin.
struct QueuedLine {
    tracker: Arc<Mutex<Quiescence>>,
    guard: QueuedWriteCheck,
    uuid: String,
}

impl WriteGate for QueuedLine {
    fn admit(&mut self, write: &mut dyn FnMut() -> FirstWrite) {
        {
            let mut tracker = self.tracker.lock_recover();
            let quiescence = if self.guard.waits_only_for_turn() {
                tracker.turn_quiescence()
            } else {
                tracker.status(Instant::now())
            };
            self.guard.admit(quiescence, &mut || {
                let first = write();
                if first == FirstWrite::Accepted {
                    tracker.prompt_written(Some(&self.uuid));
                }
                first
            });
        }
        self.guard.released();
    }

    fn committed(&mut self) {
        self.guard.committed();
    }
}
