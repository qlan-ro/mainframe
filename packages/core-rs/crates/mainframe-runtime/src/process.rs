//! The daemon's one process module: signal delivery, TERM→grace→KILL
//! escalation, run-with-capture, stdin/stdout pumps, and a child owner that
//! kills and reaps on drop. Consumers keep their own supervision policy (what
//! to broadcast, which registry to update) and call in here for the mechanics.

mod capture;
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub mod fd_limit;
mod gated_writer;
pub mod identity;
pub mod inspect;
mod managed;
mod pumps;
mod reach;
mod signal;

pub use capture::{
    ExecError, RetainedOutput, run_captured, run_captured_group, run_captured_limited,
    run_captured_prefix, run_captured_with_input,
};
pub use gated_writer::{FirstWrite, LineAdmission, WriteGate, spawn_gated_writer};
pub use managed::{ExitLatch, ManagedProcess, TailBuffer};
pub use pumps::{
    PUMP_DRAIN_GRACE, PumpTasks, STDIN_QUEUE_CAPACITY, StdinPermit, StdinWriteError, StdinWriter,
    finish_pumps, spawn_chunk_pump, spawn_line_pump, spawn_stdin_writer,
};
pub use reach::GroupGuard;
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub use signal::child_exited_unreaped;
pub use signal::{
    Signal, Target, Terminated, is_alive, is_group_alive, signal, terminate, terminate_with,
    uptime_ms,
};

#[cfg(unix)]
pub fn is_fd_exhaustion(error: &std::io::Error) -> bool {
    use rustix::io::Errno;
    matches!(
        Errno::from_io_error(error),
        Some(Errno::MFILE | Errno::NFILE)
    )
}

#[cfg(unix)]
pub fn parent_pid() -> Option<u32> {
    rustix::process::getppid().and_then(|pid| u32::try_from(pid.as_raw_pid()).ok())
}

/// A CLI child the way every adapter spawns one: the resolved `PATH`, colour
/// output off, all three stdio pipes, and `kill_on_drop` as the last resort. A
/// server the agent starts must not take the daemon's own port setting.
pub fn cli_command(exe: &str, path: &crate::ResolvedPath) -> tokio::process::Command {
    let mut command = tokio::process::Command::new(exe);
    path.apply(&mut command);
    command
        .env("FORCE_COLOR", "0")
        .env("NO_COLOR", "1")
        .env_remove("DAEMON_PORT")
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    command
}

#[cfg(test)]
mod managed_tests;
#[cfg(test)]
#[path = "process_tests.rs"]
mod tests;
