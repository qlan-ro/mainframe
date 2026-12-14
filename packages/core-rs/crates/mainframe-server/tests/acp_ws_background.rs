//! Background work seen by plain clients: work outlives the turn that started
//! it, each item is announced before a snapshot lists it and finalized before
//! one drops it, lost work gets no outcome, a resume learns what still runs,
//! and a shell's output reaches every client bounded.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_types::background_task::{BackgroundTaskStatus, BackgroundWorkKind};
use serde_json::{Value, json};

use crate::background_support::{
    end, exited, has_state, kind, lists, reporting, shell, start, tracker, update, waited_on,
};
use crate::gate_support::{frames_until, initialize, position};
use crate::support::WsClient;
use crate::support::facade::{FacadeServer, interrupted, read_until};

const KEPT: usize = 64 * 1024;

/// A new connection's history-free resume: its frames up to the reply.
async fn resume(facade: &FacadeServer) -> (WsClient, Vec<Value>) {
    let mut ws = initialize(facade, json!({})).await;
    ws.send_json(
        &json!({ "jsonrpc": "2.0", "id": 1, "method": "session/resume",
        "params": { "sessionId": facade.chat_id, "cwd": facade.cwd() } }),
    )
    .await;
    let frames = frames_until(&mut ws, |f| f["id"] == 1).await;
    (ws, frames)
}

fn decoded(data: &Value) -> Vec<u8> {
    STANDARD.decode(data.as_str().unwrap()).unwrap()
}

#[tokio::test]
async fn work_outlives_its_turn_and_is_announced_before_it_is_listed() {
    let mut turn = reporting().await;
    shell(&turn, "b1");
    for ws in [&mut turn.owner, &mut turn.peer] {
        let frames = frames_until(ws, lists(&["b1"])).await;
        let announced = update(&frames[position(&frames, |f| kind(f) == "terminal_update")]);
        assert_eq!(announced["terminalId"], "b1");
        assert_eq!(announced["command"], "make b1");
        assert_eq!(announced["capabilities"], json!({ "cancel": {} }));
        assert_eq!(update(frames.last().unwrap())["state"], "running");
    }
    turn.adapter.sink().on_result(interrupted());
    let idle = read_until(&mut turn.owner, has_state("idle")).await;
    let listed = json!([{ "type": "terminal", "terminalId": "b1" }]);
    assert_eq!(update(&idle)["background"], listed);
}

#[tokio::test]
async fn a_late_end_finalizes_the_work_before_the_list_drops_it() {
    let mut turn = reporting().await;
    shell(&turn, "b1");
    read_until(&mut turn.owner, lists(&["b1"])).await;
    turn.adapter.sink().on_result(interrupted());
    read_until(&mut turn.owner, has_state("idle")).await;
    end(&turn, "b1", BackgroundTaskStatus::Failed);
    let frames = frames_until(&mut turn.owner, lists(&[])).await;
    let ended = update(&frames[position(&frames, exited("b1"))]);
    let outcome = &ended["exitStatus"]["_meta"]["_mainframe.dev"];
    assert_eq!(outcome["status"], "failed", "{ended}");
    assert_eq!(update(frames.last().unwrap())["state"], "idle");
}

#[tokio::test]
async fn lost_work_gets_no_outcome_and_lists_stay_unreported_until_the_next_turn() {
    let mut turn = reporting().await;
    let chat = turn.facade.chat_id.clone();
    shell(&turn, "b1");
    read_until(&mut turn.owner, lists(&["b1"])).await;
    tracker(&turn).end_all_running(&chat);
    let frames = frames_until(&mut turn.owner, |f| kind(f) == "state_update").await;
    let withdrawn = update(&frames[position(&frames, |f| update(f)["terminalId"] == "b1")]);
    assert!(withdrawn.get("exitStatus").is_none(), "{withdrawn}");
    assert_eq!(withdrawn.get("capabilities"), Some(&Value::Null));
    let state = update(frames.last().unwrap());
    assert!(
        state.get("background").is_none(),
        "unknown, not empty: {state}"
    );
    turn.adapter.sink().on_result(interrupted());
    let idle = read_until(&mut turn.owner, has_state("idle")).await;
    assert!(update(&idle).get("background").is_none(), "{idle}");
    turn.owner
        .send_json(
            &json!({ "jsonrpc": "2.0", "id": 9, "method": "session/prompt",
            "params": { "sessionId": chat, "prompt": [{ "type": "text", "text": "again" }] } }),
        )
        .await;
    let running = read_until(&mut turn.owner, has_state("running")).await;
    assert_eq!(update(&running)["background"], json!([]));
}

#[tokio::test]
async fn a_resume_learns_running_work_before_its_reply_and_every_client_sees_its_end() {
    let mut turn = reporting().await;
    shell(&turn, "b1");
    for ws in [&mut turn.owner, &mut turn.peer] {
        read_until(ws, lists(&["b1"])).await;
    }
    turn.adapter.sink().on_result(interrupted());
    read_until(&mut turn.owner, has_state("idle")).await;
    let (mut back, frames) = resume(&turn.facade).await;
    let announced = position(&frames, |f| update(f)["terminalId"] == "b1");
    let state = position(&frames, |f| kind(f) == "state_update");
    assert!(announced < state, "{frames:?}");
    assert!(lists(&["b1"])(&frames[state]), "{}", frames[state]);
    end(&turn, "b1", BackgroundTaskStatus::Completed);
    for ws in [&mut back, &mut turn.owner, &mut turn.peer] {
        let frames = frames_until(ws, lists(&[])).await;
        position(&frames, exited("b1"));
    }
}

/// A task output file the daemon accepts as the CLI's own spool file.
#[cfg(unix)]
fn spool_file(task_id: &str) -> Option<(tempfile::TempDir, std::path::PathBuf)> {
    use std::os::unix::fs::DirBuilderExt as _;
    let uid = std::process::Command::new("id").arg("-u").output().ok()?;
    let uid = String::from_utf8(uid.stdout).ok()?.trim().to_string();
    if uid == "0" {
        return None;
    }
    let base = std::env::var("CLAUDE_CODE_TMPDIR").unwrap_or_default();
    let base = if base.is_empty() { "/tmp".into() } else { base };
    let root = format!("{base}/claude-{uid}");
    std::fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(&root)
        .ok()?;
    let scratch = tempfile::TempDir::new_in(&root).ok()?;
    let tasks = scratch.path().join("session").join("tasks");
    std::fs::create_dir_all(&tasks).ok()?;
    let path = tasks.join(format!("{task_id}.output"));
    Some((scratch, path))
}

#[cfg(unix)]
#[tokio::test]
async fn a_shell_streams_its_output_and_clients_keep_only_its_tail() {
    use std::io::Write as _;
    let Some((_scratch, path)) = spool_file("o1") else {
        return;
    };
    let mut turn = reporting().await;
    std::fs::write(&path, b"first\n").unwrap();
    let output = path.to_string_lossy().into_owned();
    start(&turn, "o1", BackgroundWorkKind::Bash, "use-o1", output);
    let chunk = read_until(&mut turn.owner, |f| kind(f) == "terminal_output_chunk").await;
    assert_eq!(decoded(&update(&chunk)["data"]), b"first\n");
    let mut file = std::fs::OpenOptions::new()
        .append(true)
        .open(&path)
        .unwrap();
    file.write_all(&vec![b'x'; 70 * 1024]).unwrap();
    let replaced = read_until(&mut turn.owner, |f| update(f).get("output").is_some()).await;
    let tail = decoded(&update(&replaced)["output"]["data"]);
    assert!(tail.len() == KEPT && tail.iter().all(|b| *b == b'x'));
    let (_back, frames) = resume(&turn.facade).await;
    let announced = update(&frames[position(&frames, |f| update(f)["terminalId"] == "o1")]);
    assert_eq!(decoded(&announced["output"]["data"]).len(), KEPT);
}

#[tokio::test]
async fn a_task_its_call_waits_on_is_listed_only_once_it_moves_to_the_background() {
    let mut turn = reporting().await;
    waited_on(&turn, "b0");
    shell(&turn, "b1");
    let frames = frames_until(&mut turn.owner, lists(&["b1"])).await;
    let b0 = |f: &Value| update(f)["terminalId"] == "b0";
    assert!(!frames.iter().any(b0), "{frames:?}");
    tracker(&turn).move_to_background(&turn.facade.chat_id, "b0");
    let frames = frames_until(&mut turn.owner, lists(&["b1", "b0"])).await;
    let announced = update(&frames[position(&frames, b0)]);
    assert_eq!(announced["command"], "make b0");
}
