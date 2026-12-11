//! Reads a process's start time from the kernel. A zombie counts as gone:
//! it runs nothing and no signal affects it.

use super::identity::{Inspection, InspectionError};
#[cfg(any(target_os = "linux", target_os = "macos", test))]
use super::identity::{ProcessIdentity, ProcessInfo, StartTime};

#[cfg(target_os = "macos")]
pub(super) fn inspect(pid: u32) -> Inspection {
    use libproc::libproc::{bsd_info::BSDInfo, proc_pid::pidinfo};

    /// `SZOMB` in `<sys/proc.h>`.
    const ZOMBIE: u32 = 5;
    /// Makes `proc_pidinfo` answer for zombies too, instead of failing.
    const INCLUDE_ZOMBIES: u64 = 1;

    let raw_pid = i32::try_from(pid).map_err(|_| InspectionError)?;
    let Ok(row) = pidinfo::<BSDInfo>(raw_pid, INCLUDE_ZOMBIES) else {
        return gone_or_unreadable(pid);
    };
    if row.pbi_status == ZOMBIE {
        return Ok(None);
    }
    if row.pbi_pid != pid || row.pbi_start_tvsec == 0 {
        return Err(InspectionError);
    }
    Ok(Some(ProcessInfo {
        identity: ProcessIdentity {
            pid,
            started: StartTime(row.pbi_start_tvsec, row.pbi_start_tvusec),
        },
        parent: row.pbi_ppid,
    }))
}

#[cfg(target_os = "linux")]
pub(super) fn inspect(pid: u32) -> Inspection {
    match std::fs::read(format!("/proc/{pid}/stat")) {
        Ok(stat) => parse_stat(pid, &stat),
        Err(_) => gone_or_unreadable(pid),
    }
}

/// The command name, field 2, may contain spaces and parentheses, so fields
/// are counted from the last `)`.
#[cfg(any(target_os = "linux", test))]
fn parse_stat(pid: u32, stat: &[u8]) -> Inspection {
    const STATE: usize = 0;
    const PARENT: usize = 1;
    const START_TICKS: usize = 19;

    let name_end = stat.iter().rposition(|&byte| byte == b')');
    let fields: Vec<_> = name_end
        .and_then(|end| std::str::from_utf8(&stat[end + 1..]).ok())
        .ok_or(InspectionError)?
        .split_ascii_whitespace()
        .collect();
    let field = |index: usize| fields.get(index).copied().ok_or(InspectionError);
    if matches!(field(STATE)?, "Z" | "X") {
        return Ok(None);
    }
    let parent = field(PARENT)?.parse().map_err(|_| InspectionError)?;
    let ticks = field(START_TICKS)?.parse().map_err(|_| InspectionError)?;
    Ok(Some(ProcessInfo {
        identity: ProcessIdentity {
            pid,
            started: StartTime(ticks, 0),
        },
        parent,
    }))
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub(super) fn inspect(pid: u32) -> Inspection {
    gone_or_unreadable(pid)
}

fn gone_or_unreadable(pid: u32) -> Inspection {
    if mainframe_runtime::process::is_alive(pid) {
        Err(InspectionError)
    } else {
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[test]
    fn a_child_has_a_stable_identity_until_it_exits_even_if_nobody_reaps_it() {
        let mut child = Command::new("cat").stdin(Stdio::piped()).spawn().unwrap();
        let first = inspect(child.id()).unwrap().unwrap();
        assert_eq!(first.parent, std::process::id());
        assert_eq!(
            inspect(child.id()).unwrap().unwrap().identity,
            first.identity
        );

        drop(child.stdin.take());
        while !mainframe_runtime::process::child_exited_unreaped(child.id()).unwrap() {
            std::thread::yield_now();
        }
        assert!(inspect(child.id()).unwrap().is_none(), "zombie");
        child.wait().unwrap();
        assert!(inspect(child.id()).unwrap().is_none(), "reaped");
    }

    #[test]
    fn a_stat_row_is_read_past_a_name_holding_spaces_and_parentheses() {
        let row = |state: &str| {
            format!("42 (a) b) {state} 7 42 42 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 98765 1 2\n")
        };
        let process = parse_stat(42, row("S").as_bytes()).unwrap().unwrap();
        assert_eq!(process.parent, 7);
        assert_eq!(process.identity.started, StartTime(98765, 0));
        assert!(parse_stat(42, row("Z").as_bytes()).unwrap().is_none());
        assert!(parse_stat(42, b"42 (truncated) S 7").is_err());
    }
}
