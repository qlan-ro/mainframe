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
    let mut command = Command::new("pgrep");
    command.args(["-P", &pid.to_string()]);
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

pub async fn descendants(pid: u32, path: Option<&ResolvedPath>) -> Vec<u32> {
    let mut all = vec![pid];
    let mut index = 0;
    while index < all.len() {
        for child in children(all[index], path).await.unwrap_or_default() {
            if !all.contains(&child) {
                all.push(child);
            }
        }
        index += 1;
    }
    all.remove(0);
    all
}

pub fn parse_pids(stdout: &str, accept: impl Fn(&str) -> bool) -> Vec<u32> {
    let mut pids: Vec<u32> = Vec::new();
    let mut pending_pid: Option<u32> = None;
    for line in stdout.split('\n') {
        let Some(tag) = line.chars().next() else {
            continue;
        };
        let rest = &line[tag.len_utf8()..];
        if tag == 'p' {
            pending_pid = rest.parse::<u32>().ok().filter(|pid| *pid > 0);
        } else if tag == 'a'
            && accept(rest)
            && let Some(pid) = pending_pid.take()
        {
            pids.push(pid);
        }
    }
    pids
}
