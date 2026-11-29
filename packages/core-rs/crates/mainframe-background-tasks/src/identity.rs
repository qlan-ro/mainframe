use mainframe_runtime::{ResolvedPath, process::run_captured};
use std::{future::Future, pin::Pin, sync::Arc, time::Duration};
use tokio::process::Command;

mod native;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ProcessIdentity {
    pub(crate) pid: u32,
    pub(crate) started: String,
}

impl ProcessIdentity {
    pub(crate) fn is_precise(&self) -> bool {
        self.started.contains('|')
    }

    pub(crate) fn verify(&self, observed: &Self) -> Result<bool, InspectionError> {
        if self.pid == observed.pid && self.is_precise() && !observed.is_precise() {
            return Err(InspectionError);
        }
        Ok(self.matches_observed(observed))
    }

    fn matches_observed(&self, observed: &Self) -> bool {
        self.pid == observed.pid
            && (self.started.split('|').next() == observed.started.split('|').next()
                || observed
                    .started
                    .split_once('|')
                    .is_some_and(|(_, coarse)| !coarse.is_empty() && self.started == coarse))
    }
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
    if let Ok(info) = native::read(pid) {
        return Ok(info);
    }
    inspect_ps(pid, path).await
}

async fn inspect_ps(pid: u32, path: ResolvedPath) -> Inspection {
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

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[tokio::test]
    async fn native_start_matches_ps_and_has_a_precise_component() {
        let path = ResolvedPath::from_value("/usr/bin:/bin");
        let pid = std::process::id();
        let precise = inspect(pid, path.clone()).await.unwrap().unwrap();
        let coarse = inspect_ps(pid, path).await.unwrap().unwrap();
        assert!(coarse.identity.matches_observed(&precise.identity));
        assert!(!precise.identity.matches_observed(&coarse.identity));
    }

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

#[cfg(test)]
mod matching_tests {
    use super::ProcessIdentity;

    fn identity(started: &str) -> ProcessIdentity {
        ProcessIdentity {
            pid: 42,
            started: started.into(),
        }
    }

    #[test]
    fn precise_start_distinguishes_processes_in_same_second() {
        let first = identity("mac:1:10|Thu Jan  1 00:00:01 1970");
        let second = identity("mac:1:20|Thu Jan  1 00:00:01 1970");
        assert!(first.matches_observed(&first));
        assert!(!first.matches_observed(&second));
    }

    #[test]
    fn stored_ps_start_matches_precise_read_at_whole_seconds() {
        let coarse = identity("Thu Jan  1 00:00:01 1970");
        let precise = identity("mac:1:10|Thu Jan  1 00:00:01 1970");
        assert!(coarse.matches_observed(&precise));
        assert!(!precise.matches_observed(&coarse));
        assert!(!identity("Thu Jan  1 00:00:02 1970").matches_observed(&precise));
    }
}
