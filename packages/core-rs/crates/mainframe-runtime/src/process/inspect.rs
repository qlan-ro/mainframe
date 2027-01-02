use super::run_captured;
use crate::ResolvedPath;
use std::time::Duration;
use tokio::process::Command;

async fn output(program: &str, args: &[&str], path: Option<&ResolvedPath>) -> Option<String> {
    let mut command = Command::new(program);
    command.args(args);
    if let Some(path) = path {
        path.apply(&mut command);
    }
    let output = run_captured(command, Some(Duration::from_secs(5)))
        .await
        .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

pub async fn command_line(pid: u32, path: Option<&ResolvedPath>) -> Option<String> {
    process_field(pid, "command=", path).await
}

pub async fn command_name(pid: u32, path: Option<&ResolvedPath>) -> Option<String> {
    process_field(pid, "comm=", path).await
}

async fn process_field(pid: u32, field: &str, path: Option<&ResolvedPath>) -> Option<String> {
    let value = output("ps", &["-p", &pid.to_string(), "-o", field], path).await?;
    let value = value.trim();
    (!value.is_empty()).then(|| value.to_string())
}

pub async fn cwd(pid: u32, path: Option<&ResolvedPath>) -> Option<String> {
    let value = output(
        "lsof",
        &["-a", "-d", "cwd", "-p", &pid.to_string(), "-Fn"],
        path,
    )
    .await?;
    let value = value
        .lines()
        .find_map(|line| line.strip_prefix('n'))?
        .trim();
    (!value.is_empty()).then(|| value.to_string())
}

pub async fn children(pid: u32, path: Option<&ResolvedPath>) -> std::io::Result<Vec<u32>> {
    pgrep("-P", pid, path).await
}

/// The processes that belong to process group `pgid`.
pub async fn group_members(pgid: u32, path: Option<&ResolvedPath>) -> std::io::Result<Vec<u32>> {
    pgrep("-g", pgid, path).await
}

async fn pgrep(by: &str, id: u32, path: Option<&ResolvedPath>) -> std::io::Result<Vec<u32>> {
    let mut command = Command::new("pgrep");
    command.args([by, &id.to_string()]);
    if let Some(path) = path {
        path.apply(&mut command);
    }
    let output = run_captured(command, Some(Duration::from_secs(5)))
        .await
        .map_err(std::io::Error::other)?;
    match output.status.code() {
        Some(0) => Ok(String::from_utf8_lossy(&output.stdout)
            .split_whitespace()
            .filter_map(|value| value.parse::<u32>().ok())
            .filter(|pid| *pid > 0)
            .collect()),
        Some(1) => Ok(Vec::new()),
        _ => Err(std::io::Error::other(format!(
            "exited with {}",
            output.status
        ))),
    }
}
