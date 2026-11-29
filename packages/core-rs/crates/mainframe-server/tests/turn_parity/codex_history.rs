//! History half of the Codex parity tests: a recorded `codex app-server`
//! stream served back as `thread/read` by a fake app-server, loaded through
//! the production `CodexSession::load_history`.

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::sync::Arc;

use mainframe_adapter_api::AdapterSession;
use mainframe_adapter_codex::thread_registry::ThreadRegistryDeps;
use mainframe_adapter_codex::{CodexScanDeps, CodexSession};
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_display::display_pipeline::prepare_messages_for_client;
use mainframe_runtime::ResolvedPath;
use mainframe_types::adapter::SessionOptions;
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use super::support::{codex_categories, remap};

const FIXTURES: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../mainframe-adapter-codex/tests/fixtures/"
);

pub struct Recording {
    pub lines: Vec<Value>,
    pub parent: String,
}

impl Recording {
    pub fn load(name: &str) -> Self {
        let raw = std::fs::read_to_string(format!("{FIXTURES}{name}")).unwrap();
        let lines: Vec<Value> = raw
            .lines()
            .filter(|l| !l.trim().is_empty())
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        let parent = lines
            .iter()
            .find(|l| l["method"] == "thread/started")
            .and_then(|l| l["params"]["thread"]["id"].as_str())
            .or_else(|| {
                lines
                    .iter()
                    .find(|l| l["method"] == "turn/started")
                    .and_then(|l| l["params"]["threadId"].as_str())
            })
            .unwrap()
            .to_string();
        Self { lines, parent }
    }

    /// What `thread/read {includeTurns}` returns for `thread`: each turn as
    /// `turn/completed` reported it (falling back to `turn/started`), with the
    /// thread's completed items in arrival order.
    fn thread_read(&self, thread: &str) -> Value {
        let mut turns: BTreeMap<usize, (String, Value, Vec<Value>)> = BTreeMap::new();
        let mut order: Vec<String> = Vec::new();
        for line in &self.lines {
            let params = &line["params"];
            if params["threadId"] != thread {
                continue;
            }
            match line["method"].as_str() {
                Some("turn/started" | "turn/completed") => {
                    let id = params["turn"]["id"].as_str().unwrap().to_string();
                    let index = order.iter().position(|t| *t == id).unwrap_or_else(|| {
                        order.push(id.clone());
                        order.len() - 1
                    });
                    let entry = turns
                        .entry(index)
                        .or_insert_with(|| (id.clone(), json!({}), Vec::new()));
                    entry.1 = params["turn"].clone();
                }
                Some("item/completed") => {
                    let turn = params["turnId"].as_str().unwrap_or_default();
                    let mut item = params["item"].clone();
                    // The daemon sends its prompt id as `clientUserMessageId`;
                    // the app-server records it as the item's `clientId`.
                    if item["type"] == "userMessage" && thread == self.parent {
                        item["clientId"] = json!(super::daemon_id(&item));
                    }
                    if let Some(index) = order.iter().position(|t| t == turn) {
                        turns.get_mut(&index).unwrap().2.push(item);
                    }
                }
                _ => {}
            }
        }
        let turns: Vec<Value> = turns
            .into_values()
            .map(|(_, mut turn, items)| {
                turn["items"] = json!(items);
                if turn["status"] == "inProgress" {
                    turn["status"] = json!("completed");
                }
                turn
            })
            .collect();
        json!({ "thread": { "id": thread, "turns": turns } })
    }

    fn threads(&self) -> Vec<String> {
        let mut ids: Vec<String> = Vec::new();
        for line in &self.lines {
            if let Some(id) = line["params"]["threadId"].as_str()
                && !ids.iter().any(|t| t == id)
            {
                ids.push(id.to_string());
            }
        }
        ids
    }
}

fn fake_app_server(dir: &Path) -> std::path::PathBuf {
    let script = format!(
        r#"#!/bin/sh
while IFS= read -r line; do
  method=$(printf '%s' "$line" | sed -n 's/.*"method":"\([^"]*\)".*/\1/p')
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  case "$method" in
    initialize)
      printf '{{"id":%s,"result":{{"userAgent":"codex/0.155.1","codexHome":"/tmp/.codex"}}}}\n' "$id" ;;
    initialized) ;;
    thread/read)
      tid=$(printf '%s' "$line" | sed -n 's/.*"threadId":"\([^"]*\)".*/\1/p')
      if [ -f '{dir}/'"$tid"'.json' ]; then
        printf '{{"id":%s,"result":' "$id"; cat '{dir}/'"$tid"'.json'; printf '}}\n'
      else
        printf '{{"id":%s,"error":{{"code":-32600,"message":"no such thread"}}}}\n' "$id"
      fi ;;
    *)
      if [ -n "$id" ]; then printf '{{"id":%s,"result":{{}}}}\n' "$id"; fi ;;
  esac
done
"#,
        dir = dir.display()
    );
    let fake = dir.join("codex");
    std::fs::write(&fake, script).unwrap();
    let mut perms = std::fs::metadata(&fake).unwrap().permissions();
    perms.set_mode(0o755);
    std::fs::set_permissions(&fake, perms).unwrap();
    fake
}

/// A Codex `state_5.sqlite` in `dir` naming each `(thread id, nickname)` as a
/// sub-agent, as the CLI writes it: what both halves read in place of the real
/// `~/.codex/state_5.sqlite`, so no test depends on the machine it runs on.
pub fn registry(dir: &Path, agents: &[(&str, &str)]) -> ThreadRegistryDeps {
    let path = dir.join("state_5.sqlite");
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute(
        "CREATE TABLE threads (id TEXT PRIMARY KEY, agent_nickname TEXT, agent_role TEXT, rollout_path TEXT)",
        [],
    )
    .unwrap();
    for (id, nickname) in agents {
        db.execute(
            "INSERT INTO threads (id, agent_nickname) VALUES (?1, ?2)",
            rusqlite::params![id, nickname],
        )
        .unwrap();
    }
    ThreadRegistryDeps {
        db_path: Some(path),
    }
}

pub async fn run_history(
    recording: &Recording,
    registry: ThreadRegistryDeps,
) -> Vec<DisplayMessage> {
    let dir = tempfile::tempdir().unwrap();
    for thread in recording.threads() {
        let body = serde_json::to_string(&recording.thread_read(&thread)).unwrap();
        std::fs::write(dir.path().join(format!("{thread}.json")), body).unwrap();
    }
    let fake = fake_app_server(dir.path());
    let session = CodexSession::new(
        SessionOptions {
            project_path: std::env::temp_dir().to_string_lossy().into_owned(),
            chat_id: Some(recording.parent.clone()),
            mainframe_chat_id: super::CHAT_ID.to_string(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        ResolvedPath::from_value("/usr/bin:/bin"),
        Arc::new(BackgroundTaskTracker::new()),
    );
    session.set_history_executable(fake.to_str().unwrap());
    session.set_scan_deps(CodexScanDeps {
        registry,
        ..CodexScanDeps::default()
    });
    let raw = session.load_history().await.unwrap();
    assert!(
        !raw.is_empty(),
        "the fake app-server must serve the history"
    );
    prepare_messages_for_client(&remap(raw, super::CHAT_ID), Some(&codex_categories()))
}
