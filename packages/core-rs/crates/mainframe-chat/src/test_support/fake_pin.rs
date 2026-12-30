//! What the fakes answer when a fork point is pinned.

use mainframe_adapter_api::{ForkPinError, ForkPinRequest};
use mainframe_types::adapter::ForkSource;

/// `pin_fork_point`'s configurable failure, for fork_chat's status-mapping tests.
#[derive(Clone)]
pub(crate) enum PinFailure {
    Unsupported,
    TranscriptMissing,
    Failed(String),
    PointNotFound(String),
}

pub(super) fn pinned(
    failure: Option<PinFailure>,
    request: ForkPinRequest,
) -> Result<ForkSource, ForkPinError> {
    match failure {
        Some(PinFailure::Unsupported) => Err(ForkPinError::Unsupported),
        Some(PinFailure::TranscriptMissing) => Err(ForkPinError::TranscriptMissing),
        Some(PinFailure::Failed(message)) => Err(ForkPinError::Failed(message)),
        Some(PinFailure::PointNotFound(reason)) => Err(ForkPinError::PointNotFound(reason)),
        // A cut is echoed as the pinned turn so tests can see it
        // survive into the stored pending fork.
        None => Ok(ForkSource {
            source_session_id: request.source_session_id,
            resume_path: Some(format!("{}/snapshot.jsonl", request.dest_dir)),
            last_turn_id: request.cut.map(|cut| cut.vendor_message_id),
        }),
    }
}
