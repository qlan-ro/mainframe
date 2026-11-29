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
    pub(crate) group: u32,
}

pub(crate) type InspectProcess =
    Arc<dyn Fn(u32) -> Pin<Box<dyn Future<Output = Option<ProcessInfo>> + Send>> + Send + Sync>;

pub(crate) async fn inspect(pid: u32, path: ResolvedPath) -> Option<ProcessInfo> {
    let mut command = Command::new("ps");
    command.args(["-p", &pid.to_string(), "-o", "ppid=,pgid=,lstart="]);
    command.env("LC_ALL", "C").env("TZ", "UTC");
    path.apply(&mut command);
    let output = run_captured(command, Some(Duration::from_secs(5)))
        .await
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let value = std::str::from_utf8(&output.stdout).ok()?.trim();
    let mut fields = value.splitn(2, char::is_whitespace);
    let parent = fields.next()?.parse().ok()?;
    let mut fields = fields.next()?.trim_start().splitn(2, char::is_whitespace);
    let group = fields.next()?.parse().ok()?;
    let started = fields.next()?.trim_start();
    if started.is_empty() {
        return None;
    }
    Some(ProcessInfo {
        identity: ProcessIdentity {
            pid,
            started: started.to_owned(),
        },
        parent,
        group,
    })
}
