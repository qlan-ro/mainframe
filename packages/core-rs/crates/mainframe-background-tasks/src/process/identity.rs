/// A process, told apart from any later one that reuses its pid.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ProcessIdentity {
    pub(crate) pid: u32,
    pub(crate) started: StartTime,
}

/// When the kernel started a process, in the platform's own units: seconds
/// and microseconds on macOS, clock ticks since boot on Linux.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct StartTime(pub(crate) u64, pub(crate) u64);

#[derive(Clone, Copy, Debug)]
pub(crate) struct ProcessInfo {
    pub(crate) identity: ProcessIdentity,
    pub(crate) parent: u32,
}

/// The process exists, but its start time could not be read.
#[derive(Clone, Copy, Debug, PartialEq, Eq, thiserror::Error)]
#[error("process identity could not be verified")]
pub(crate) struct InspectionError;

/// `Ok(None)` when no such process is running.
pub(crate) type Inspection = Result<Option<ProcessInfo>, InspectionError>;
