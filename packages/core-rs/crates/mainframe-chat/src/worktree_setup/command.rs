use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use mainframe_runtime::process::{Signal, Target, signal};
use tokio::io::AsyncReadExt as _;
use tokio::process::Command;

/// What a command printed last can arrive just after it ended.
const LAST_WORDS: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Exit {
    Done,
    /// A command that a signal ended reads as the shell would report it.
    Code(i32),
    NotStarted(String),
}

/// Kills what the command started when the run is dropped before its end.
struct Group(Option<u32>);

impl Drop for Group {
    fn drop(&mut self) {
        if let Some(pid) = self.0
            && let Err(error) = signal(Target::Group(pid), Signal::Kill)
        {
            tracing::warn!(pid, %error, "a worktree setup command was not stopped");
        }
    }
}

pub(super) async fn run(
    line: &str,
    folder: &Path,
    env: HashMap<String, String>,
    mut printed: impl FnMut(&[u8]),
) -> Exit {
    let spawned = Command::new("/bin/sh")
        .args(["-c", &format!("exec 2>&1\n{line}")])
        .current_dir(folder)
        .env_clear()
        .envs(env)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .process_group(0)
        .kill_on_drop(true)
        .spawn();
    let mut child = match spawned {
        Ok(child) => child,
        Err(error) => return Exit::NotStarted(error.to_string()),
    };
    let mut group = Group(child.id());
    let status = {
        let mut stdout = child.stdout.take();
        let mut buffer = [0; 4096];
        let mut ended = None;
        // Something it left running can keep the pipe open, so its own end decides.
        while let Some(pipe) = stdout.as_mut() {
            tokio::select! {
                biased;
                read = pipe.read(&mut buffer) => match read {
                    Ok(0) | Err(_) => stdout = None,
                    Ok(read) => printed(&buffer[..read]),
                },
                status = child.wait(), if ended.is_none() => ended = Some(status),
                () = tokio::time::sleep(LAST_WORDS), if ended.is_some() => break,
            }
        }
        match ended {
            Some(ended) => ended,
            None => child.wait().await,
        }
    };
    group.0 = None;
    match status {
        Ok(status) if status.success() => Exit::Done,
        Ok(status) => Exit::Code(status.code().unwrap_or(-1)),
        Err(error) => Exit::NotStarted(error.to_string()),
    }
}
