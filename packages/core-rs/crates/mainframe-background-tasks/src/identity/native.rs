use super::{Inspection, InspectionError};
#[cfg(any(target_os = "linux", target_os = "macos"))]
use super::{ProcessIdentity, ProcessInfo};

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn info(pid: u32, parent: u32, precise: String, epoch_seconds: Option<u64>) -> ProcessInfo {
    let coarse = epoch_seconds
        .and_then(|seconds| i64::try_from(seconds).ok())
        .and_then(|seconds| chrono::DateTime::from_timestamp(seconds, 0))
        .map(|date| date.format("%a %b %e %H:%M:%S %Y").to_string())
        .unwrap_or_default();
    ProcessInfo {
        identity: ProcessIdentity {
            pid,
            started: format!("{precise}|{coarse}"),
        },
        parent,
    }
}

#[cfg(target_os = "macos")]
pub(super) fn read(pid: u32) -> Inspection {
    use libproc::libproc::{bsd_info::BSDInfo, proc_pid::pidinfo};

    let raw_pid = i32::try_from(pid).map_err(|_| InspectionError)?;
    let row = pidinfo::<BSDInfo>(raw_pid, 0).map_err(|_| InspectionError)?;
    if row.pbi_pid != pid || row.pbi_start_tvsec == 0 {
        return Err(InspectionError);
    }
    Ok(Some(info(
        pid,
        row.pbi_ppid,
        format!("mac:{}:{}", row.pbi_start_tvsec, row.pbi_start_tvusec),
        Some(row.pbi_start_tvsec),
    )))
}

#[cfg(target_os = "linux")]
pub(super) fn read(pid: u32) -> Inspection {
    let row = match std::fs::read(format!("/proc/{pid}/stat")) {
        Ok(row) => row,
        Err(error)
            if error.kind() == std::io::ErrorKind::NotFound
                && std::path::Path::new("/proc/self/stat").is_file() =>
        {
            return Ok(None);
        }
        Err(_) => return Err(InspectionError),
    };
    let end = row
        .iter()
        .rposition(|&byte| byte == b')')
        .ok_or(InspectionError)?;
    let tail = std::str::from_utf8(&row[end + 1..]).map_err(|_| InspectionError)?;
    let mut fields = tail.split_ascii_whitespace();
    let parent = fields
        .nth(1)
        .and_then(|field| field.parse().ok())
        .ok_or(InspectionError)?;
    let ticks: u64 = fields
        .nth(17)
        .and_then(|field| field.parse().ok())
        .ok_or(InspectionError)?;

    static BOOT: std::sync::OnceLock<Option<u64>> = std::sync::OnceLock::new();
    let boot = BOOT.get_or_init(|| {
        std::fs::read_to_string("/proc/stat")
            .ok()?
            .lines()
            .find_map(|line| line.strip_prefix("btime "))?
            .parse()
            .ok()
    });
    let seconds = boot.and_then(|boot| {
        boot.checked_add(ticks.checked_div(rustix::param::clock_ticks_per_second())?)
    });
    Ok(Some(info(pid, parent, format!("linux:{ticks}"), seconds)))
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub(super) fn read(_: u32) -> Inspection {
    Err(InspectionError)
}
