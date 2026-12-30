//! A session that may only use Mainframe's tools has none of Codex's own and
//! none of the person's MCP servers, or it doesn't start.
#![cfg(unix)]

use std::path::Path;
use std::sync::Arc;

use mainframe_adapter_api::{AdapterError, AdapterSession};
use mainframe_adapter_codex::CodexSession;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_runtime::ResolvedPath;
use mainframe_runtime::test_support::write_python_script;
use mainframe_types::adapter::{SessionOptions, SessionSpawnOptions};
use mainframe_types::orchestration::{OrchestrationMcpLaunch, SecretToken};
use mainframe_types::settings::ExecutionMode;
use serde_json::{Value, json};

use crate::common::Recorder;

/// Answers `config/read` with the content of `config.json`, and appends its
/// arguments and what it is sent to `seen`.
const FAKE_CODEX: &str = r#"#!/usr/bin/python3
import json, pathlib, sys
root = pathlib.Path(sys.argv[0]).parent
def note(value):
    with open(root / 'seen', 'a') as seen: seen.write(json.dumps(value) + '\n')
note({'argv': sys.argv[1:]})
for line in sys.stdin:
    request = json.loads(line)
    note(request)
    if 'id' not in request: continue
    result = {'thread': {'id': 'thread-1'}, 'turn': {'id': 'turn-1', 'status': 'inProgress'}, 'model': 'm'}
    if request['method'] == 'config/read': result = json.loads((root / 'config.json').read_text())
    print(json.dumps({'id': request['id'], 'result': result}), flush=True)
"#;

pub(crate) struct Spawn<'a> {
    pub(crate) executable: &'a Path,
    pub(crate) project: &'a Path,
    pub(crate) codex_home: Option<&'a Path>,
    pub(crate) url: String,
    pub(crate) thread: Option<String>,
    /// Otherwise it may only use Mainframe's tools.
    pub(crate) read_only: bool,
}

impl Spawn<'_> {
    pub(crate) async fn send(self, recorder: &Recorder) -> Result<CodexSession, AdapterError> {
        let resumes = self.thread.is_some();
        let options = SessionOptions {
            codex_home: self.codex_home.map(Path::to_owned),
            project_path: self.project.to_string_lossy().into_owned(),
            chat_id: self.thread,
            mainframe_chat_id: "chat-1".into(),
            session_file_path: None,
            fork_source: None,
        };
        let path = ResolvedPath::from_value("/usr/bin:/bin");
        let tasks = Arc::new(BackgroundTaskTracker::new());
        let session = CodexSession::new(options, None, path, tasks);
        session.set_transcript_present_override(resumes);
        let spawn = SessionSpawnOptions {
            model: Some("gpt-6-luna".into()),
            permission_mode: Some(ExecutionMode::Yolo),
            plan_mode: None,
            executable_path: Some(self.executable.to_string_lossy().into_owned()),
            system_prompt: None,
            tuning: None,
            small_fast_model: None,
            default_model: None,
            no_persistence: None,
            orchestration_mcp: (!self.read_only).then(|| OrchestrationMcpLaunch {
                url: self.url,
                token: SecretToken::new("tok".into()),
                system_prompt: "Use the app.".into(),
                only_these_tools: true,
            }),
            read_only: self.read_only,
        };
        session.spawn(Some(spawn), Some(recorder.sink())).await?;
        session.send_message("go".into(), Vec::new(), None).await?;
        Ok(session)
    }
}

pub(crate) fn lines(file: &Path) -> Vec<Value> {
    let text = std::fs::read_to_string(file).unwrap_or_default();
    text.lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

async fn send_to_fake(
    config: Value,
    read_only: bool,
) -> (Result<CodexSession, AdapterError>, Vec<Value>) {
    let dir = tempfile::tempdir().unwrap();
    let executable = dir.path().join("codex");
    write_python_script(&executable, FAKE_CODEX).unwrap();
    std::fs::write(dir.path().join("config.json"), config.to_string()).unwrap();
    let spawn = Spawn {
        executable: &executable,
        project: dir.path(),
        codex_home: None,
        url: "http://127.0.0.1:1/mcp".into(),
        thread: None,
        read_only,
    };
    let sent = spawn.send(&Recorder::new()).await;
    (sent, lines(&dir.path().join("seen")))
}

#[tokio::test]
async fn it_switches_off_everything_else_and_never_asks() {
    let server = json!({ "command": "x", "env": { "KEY": "a-secret" } });
    let servers = json!({ "plain": server, "dot.ted": server, "mainframe": server });
    let (sent, seen) = send_to_fake(json!({ "config": { "mcp_servers": servers } }), false).await;
    sent.unwrap();
    let argv: Vec<String> = seen
        .iter()
        .filter_map(|line| serde_json::from_value(line.get("argv")?.clone()).ok())
        .next_back()
        .unwrap();
    assert!(!argv.concat().contains("a-secret"));
    let at = |entry: &str| argv.iter().position(|arg| arg == entry);
    let off = at(r#"mcp_servers={"dot.ted"={enabled=false},"plain"={enabled=false}}"#);
    let ours = at(r#"mcp_servers.mainframe.url="http://127.0.0.1:1/mcp""#);
    assert!(off.is_some() && off < ours, "{argv:?}");
    for entry in [
        "features.shell_tool=false",
        "agents.enabled=false",
        "features.multi_agent_v2=false",
        "features.apps=false",
        "features.plugins=false",
        "tools.experimental_request_user_input.enabled=false",
        r#"mcp_servers.mainframe.default_tools_approval_mode="approve""#,
    ] {
        assert!(at(entry) > ours, "{entry}: {argv:?}");
    }
    for method in ["thread/start", "turn/start"] {
        let request = seen.iter().find(|line| line["method"] == method).unwrap();
        assert_eq!(request["params"]["approvalPolicy"], "never", "{method}");
        assert_eq!(request["params"]["environments"], json!([]), "{method}");
    }
}

#[tokio::test]
async fn a_read_only_session_runs_in_the_sandbox_without_what_works_outside_it() {
    let servers = json!({ "config": { "mcp_servers": { "plain": { "command": "x" } } } });
    let (sent, seen) = send_to_fake(servers, true).await;
    sent.unwrap();
    let argv = seen.iter().filter_map(|line| line.get("argv")).next_back();
    let argv = argv.unwrap().as_array().unwrap();
    for entry in [
        r#"mcp_servers={"plain"={enabled=false}}"#,
        "features.apps=false",
        "features.plugins=false",
    ] {
        assert!(argv.contains(&json!(entry)), "{entry}: {argv:?}");
    }
    let turn = seen
        .iter()
        .find(|line| line["method"] == "turn/start")
        .unwrap();
    assert_eq!(turn["params"]["approvalPolicy"], "never");
    assert_eq!(
        turn["params"]["sandboxPolicy"],
        json!({ "type": "readOnly" })
    );
}

#[tokio::test]
async fn it_does_not_start_when_the_other_servers_are_unknown() {
    let (sent, seen) = send_to_fake(json!({ "config": { "model": "m" } }), false).await;
    let error = sent.err().expect("started").to_string();
    assert!(error.contains("which MCP servers Codex has"), "{error}");
    assert!(seen.iter().all(|line| line["method"] != "thread/start"));
}
