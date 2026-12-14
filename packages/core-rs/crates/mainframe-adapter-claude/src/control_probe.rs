use std::{process::Stdio, time::Duration};

use mainframe_runtime::{
    ResolvedPath,
    process::{ManagedProcess, Signal, cli_command},
};
use serde_json::{Value, json};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{ChildStdin, ChildStdout},
};

pub(crate) async fn probe(
    executable: &str,
    path: &str,
    cwd: Option<&str>,
    requests: &[(&str, &str)],
) -> Option<Value> {
    let mut command = cli_command(executable, &ResolvedPath::from_value(path));
    if let Some(cwd) = cwd {
        command.current_dir(cwd);
    }
    let mut child = command
        .args([
            "--input-format",
            "stream-json",
            "--output-format",
            "stream-json",
            "--verbose",
            "--permission-prompt-tool",
            "stdio",
            "--no-session-persistence",
        ])
        .env_remove("CLAUDECODE")
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdin = child.stdin.take()?;
    let mut lines = BufReader::new(child.stdout.take()?).lines();
    let process = ManagedProcess::spawn(child, Vec::new());
    let result = tokio::time::timeout(Duration::from_secs(10), async {
        let mut last = None;
        for &(id, subtype) in requests {
            last = Some(request(&mut stdin, &mut lines, id, subtype).await?);
        }
        last
    })
    .await;
    process.signal(Signal::Kill);
    process.exit().wait().await;
    result.ok().flatten()
}

async fn request(
    stdin: &mut ChildStdin,
    lines: &mut Lines<BufReader<ChildStdout>>,
    id: &str,
    subtype: &str,
) -> Option<Value> {
    let request =
        json!({"type": "control_request", "request_id": id, "request": {"subtype": subtype}});
    stdin
        .write_all(format!("{request}\n").as_bytes())
        .await
        .ok()?;
    stdin.flush().await.ok()?;
    while let Ok(Some(line)) = lines.next_line().await {
        let Ok(mut event) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if event["type"] == "control_response" && event["response"]["request_id"] == id {
            let response = event["response"].take();
            return (response["subtype"] == "success").then_some(response);
        }
    }
    None
}
