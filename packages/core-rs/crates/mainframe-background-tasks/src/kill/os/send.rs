use crate::{identity::ProcessIdentity, process::ProcessDeps};
use std::io;

#[cfg(target_os = "linux")]
pub(in crate::kill) async fn verified(
    process: &ProcessDeps,
    identity: &ProcessIdentity,
    kind: super::Signal,
) -> io::Result<bool> {
    use rustix::process::{Pid, PidfdFlags, pidfd_open};

    let pid = i32::try_from(identity.pid)
        .ok()
        .and_then(Pid::from_raw)
        .ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
    with_pidfd(
        process,
        identity,
        kind,
        pidfd_open(pid, PidfdFlags::empty()),
    )
    .await
}

#[cfg(target_os = "linux")]
async fn with_pidfd(
    process: &ProcessDeps,
    identity: &ProcessIdentity,
    kind: super::Signal,
    opened: rustix::io::Result<rustix::fd::OwnedFd>,
) -> io::Result<bool> {
    use rustix::{
        io::Errno,
        process::{Signal, pidfd_send_signal},
    };

    let fd = match opened {
        Ok(fd) => fd,
        Err(Errno::SRCH) => return Ok(false),
        Err(Errno::NOSYS | Errno::PERM | Errno::INVAL) => {
            return verified_pid(process, identity, kind).await;
        }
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
pub(in crate::kill) use verified_pid as verified;

pub(in crate::kill) async fn verified_pid(
    process: &ProcessDeps,
    identity: &ProcessIdentity,
    kind: super::Signal,
) -> io::Result<bool> {
    use mainframe_runtime::process::{Signal, Target, signal};

    let kind = match kind {
        super::Signal::Sigterm => Signal::Term,
        super::Signal::Sigkill => Signal::Kill,
    };
    // A PID can be reused after this check and before kill(2).
    if !process.matches(identity).await.map_err(io::Error::other)? {
        return Ok(false);
    }
    signal(Target::Pid(identity.pid), kind)
}

#[cfg(test)]
mod tests {
    #[cfg(target_os = "linux")]
    use super::{super::Signal, *};

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn unavailable_pidfd_rechecks_and_signals_its_own_child() {
        let process = ProcessDeps::default();
        let mut child = tokio::process::Command::new("/bin/sleep")
            .arg("60")
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let pid = child.id().unwrap();
        let identity = process.inspect(pid).await.unwrap().unwrap().identity;
        for error in [rustix::io::Errno::SRCH, rustix::io::Errno::NOSYS] {
            let sent = with_pidfd(&process, &identity, Signal::Sigkill, Err(error))
                .await
                .unwrap();
            assert_eq!(sent, error == rustix::io::Errno::NOSYS);
        }
        assert!(!child.wait().await.unwrap().success());
    }
}
