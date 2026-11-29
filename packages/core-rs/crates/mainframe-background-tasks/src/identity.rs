use mainframe_runtime::{ResolvedPath, process::run_captured};
use std::{future::Future, pin::Pin, sync::Arc, time::Duration};
use tokio::process::Command;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ProcessIdentity {
    pub(crate) pid: u32,
    pub(crate) started: String,
}

#[derive(Debug)]
pub(crate) struct ProcessInfo {
    pub(crate) identity: ProcessIdentity,
    pub(crate) parent: u32,
}

#[derive(Clone, Copy, Debug, thiserror::Error)]
#[error("process identity could not be verified")]
pub(crate) struct InspectionError;

pub(crate) type Inspection = Result<Option<ProcessInfo>, InspectionError>;

pub(crate) type InspectProcess =
    Arc<dyn Fn(u32) -> Pin<Box<dyn Future<Output = Inspection> + Send>> + Send + Sync>;

pub(crate) async fn inspect(pid: u32, path: ResolvedPath) -> Inspection {
    let mut command = Command::new("ps");
    command.args(["-p", &pid.to_string(), "-o", "ppid=,lstart="]);
    command.env("LC_ALL", "C").env("TZ", "UTC");
    path.apply(&mut command);
    let output = run_captured(command, Some(Duration::from_secs(5)))
        .await
        .map_err(|_| InspectionError)?;
    if output.status.code() == Some(1) && output.stdout.is_empty() && output.stderr.is_empty() {
        return Ok(None);
    }
    if !output.status.success() {
        return Err(InspectionError);
    }
    parse_row(pid, &output.stdout).map(Some)
}

fn parse_row(pid: u32, stdout: &[u8]) -> Result<ProcessInfo, InspectionError> {
    let row = std::str::from_utf8(stdout).map_err(|_| InspectionError)?;
    let mut lines = row.lines();
    let row = lines.next().ok_or(InspectionError)?.trim();
    if lines.next().is_some() {
        return Err(InspectionError);
    }
    let (parent, started) = row.split_once(char::is_whitespace).ok_or(InspectionError)?;
    let parent = parent.parse().map_err(|_| InspectionError)?;
    let started = started.trim_start();
    chrono::NaiveDateTime::parse_from_str(started, "%a %b %e %H:%M:%S %Y")
        .map_err(|_| InspectionError)?;
    Ok(ProcessInfo {
        identity: ProcessIdentity {
            pid,
            started: started.to_owned(),
        },
        parent,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn start_time_requires_one_valid_row() {
        assert!(parse_row(42, b"  1 Mon Nov  9 13:14:15 2026\n").is_ok());
        assert!(parse_row(42, b"  1 invalid\n").is_err());
        assert!(
            parse_row(
                42,
                b"1 Mon Nov  9 13:14:15 2026\n1 Mon Nov  9 13:14:15 2026\n"
            )
            .is_err()
        );
    }
}
