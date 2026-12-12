use std::io;

use mainframe_runtime::process::{Signal, Target, signal};

use super::{ProcessIdentity, ProcessOps};

#[cfg(not(target_os = "linux"))]
pub(super) use send_by_pid as send;

/// Pins the process with a pidfd before checking its identity, so its pid
/// cannot be reused between the check and the signal.
#[cfg(target_os = "linux")]
pub(super) fn send(
    processes: &dyn ProcessOps,
    identity: ProcessIdentity,
    kind: Signal,
) -> io::Result<bool> {
    use rustix::process::{Pid, PidfdFlags, pidfd_open};

    let pid = i32::try_from(identity.pid)
        .ok()
        .and_then(Pid::from_raw)
        .ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
    send_by_pidfd(
        processes,
        identity,
        kind,
        pidfd_open(pid, PidfdFlags::empty()),
    )
}

#[cfg(target_os = "linux")]
fn send_by_pidfd(
    processes: &dyn ProcessOps,
    identity: ProcessIdentity,
    kind: Signal,
    opened: rustix::io::Result<rustix::fd::OwnedFd>,
) -> io::Result<bool> {
    use rustix::io::Errno;
    use rustix::process::pidfd_send_signal;

    let fd = match opened {
        Ok(fd) => fd,
        Err(Errno::SRCH) => return Ok(false),
        Err(Errno::NOSYS | Errno::PERM | Errno::INVAL) => {
            return send_by_pid(processes, identity, kind);
        }
        Err(error) => return Err(error.into()),
    };
    if !processes.is_running(identity).map_err(io::Error::other)? {
        return Ok(false);
    }
    let kind = match kind {
        Signal::Term => rustix::process::Signal::TERM,
        Signal::Kill => rustix::process::Signal::KILL,
        Signal::Int => rustix::process::Signal::INT,
    };
    match pidfd_send_signal(fd, kind) {
        Ok(()) => Ok(true),
        Err(Errno::SRCH) => Ok(false),
        Err(error) => Err(error.into()),
    }
}

/// The pid can still be reused between the check and the signal.
pub(super) fn send_by_pid(
    processes: &dyn ProcessOps,
    identity: ProcessIdentity,
    kind: Signal,
) -> io::Result<bool> {
    if !processes.is_running(identity).map_err(io::Error::other)? {
        return Ok(false);
    }
    signal(Target::Pid(identity.pid), kind)
}

#[cfg(test)]
mod tests {
    use super::super::OsProcesses;
    use super::*;
    use std::process::{Child, Command};

    fn sleeper() -> Child {
        Command::new("/bin/sleep").arg("60").spawn().unwrap()
    }

    fn os_processes() -> OsProcesses {
        OsProcesses::new(mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"))
    }

    #[test]
    fn signals_a_process_only_under_its_own_identity() {
        let processes = os_processes();
        let mut child = sleeper();
        let identity = processes.inspect(child.id()).unwrap().unwrap().identity;
        let mut earlier = identity;
        earlier.started.0 -= 1;

        assert!(!send(&processes, earlier, Signal::Kill).unwrap());
        assert!(child.try_wait().unwrap().is_none());

        assert!(send(&processes, identity, Signal::Kill).unwrap());
        assert!(!child.wait().unwrap().success());
        assert!(!send(&processes, identity, Signal::Kill).unwrap());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn falls_back_to_the_pid_when_pidfds_are_unavailable() {
        use rustix::io::Errno;

        let processes = os_processes();
        let mut child = sleeper();
        let identity = processes.inspect(child.id()).unwrap().unwrap().identity;
        for (error, sent) in [(Errno::SRCH, false), (Errno::NOSYS, true)] {
            let outcome = send_by_pidfd(&processes, identity, Signal::Kill, Err(error));
            assert_eq!(outcome.unwrap(), sent, "{error}");
        }
        assert!(!child.wait().unwrap().success());
    }
}
