//! Drives a queued write's guard as an adapter's stdin writer would, for the
//! idle-compaction and queue tests.

use super::WriteGuard;

/// Runs a captured guard the way an adapter's writer does when the line comes
/// up with `quiescence` and the pipe always has room; whether the line was
/// written.
pub(in crate::chat_manager) fn write_through(
    guard: &mut WriteGuard,
    quiescence: mainframe_adapter_api::adapter::InputQuiescence,
) -> bool {
    attempt_write(
        guard,
        quiescence,
        mainframe_adapter_api::adapter::FirstWrite::Accepted,
    )
}

/// Runs a captured guard whose first write attempt ends in `outcome`; whether
/// the guard attempted the write. Like an adapter, it holds the provider
/// lock over `admit` only, and any storage call under it panics.
pub(in crate::chat_manager) fn attempt_write(
    guard: &mut WriteGuard,
    quiescence: mainframe_adapter_api::adapter::InputQuiescence,
    outcome: mainframe_adapter_api::adapter::FirstWrite,
) -> bool {
    let mut attempted = false;
    {
        let _provider_lock = crate::test_support::forbid_storage();
        guard.admit(quiescence, &mut || {
            attempted = true;
            outcome
        });
    }
    guard.released();
    if attempted && outcome == mainframe_adapter_api::adapter::FirstWrite::Accepted {
        guard.committed();
    }
    attempted
}
