use crate::{identity::ProcessIdentity, process::ProcessDeps};
use std::io;

#[cfg(target_os = "linux")]
pub(super) async fn verified(
    process: &ProcessDeps,
    identity: &ProcessIdentity,
    kind: super::Signal,
) -> io::Result<bool> {
    use rustix::process::{Pid, PidfdFlags, Signal, pidfd_open, pidfd_send_signal};

    let pid = i32::try_from(identity.pid)
        .ok()
        .and_then(Pid::from_raw)
        .ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
    let fd = match pidfd_open(pid, PidfdFlags::empty()) {
        Ok(fd) => fd,
        Err(rustix::io::Errno::SRCH) => return Ok(false),
        Err(error) => return Err(error.into()),
    };
    if !process.matches(identity).await.map_err(io::Error::other)? {
        return Ok(false);
    }
    let signal = match kind {
        super::Signal::Sigterm => Signal::TERM,
        super::Signal::Sigkill => Signal::KILL,
    };
    match pidfd_send_signal(fd, signal) {
        Ok(()) => Ok(true),
        Err(rustix::io::Errno::SRCH) => Ok(false),
        Err(error) => Err(error.into()),
    }
}

#[cfg(not(target_os = "linux"))]
pub(super) async fn verified(
    process: &ProcessDeps,
    identity: &ProcessIdentity,
    kind: super::Signal,
) -> io::Result<bool> {
    use mainframe_runtime::process::{Signal, Target, signal};

    let kind = match kind {
        super::Signal::Sigterm => Signal::Term,
        super::Signal::Sigkill => Signal::Kill,
    };
    // macOS has no pidfd equivalent for kill(2), so PID reuse remains possible between these calls.
    if !process.matches(identity).await.map_err(io::Error::other)? {
        return Ok(false);
    }
    signal(Target::Pid(identity.pid), kind)
}
