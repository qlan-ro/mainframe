//! A session that may only use Mainframe's tools has none of Codex's own and
//! none of the person's MCP servers, or it doesn't start.
#![cfg(unix)]

use std::path::Path;
use std::process::{Child, Command};
use std::sync::Arc;
use std::time::Duration;

use mainframe_adapter_api::{AdapterError, AdapterSession};
use mainframe_adapter_codex::CodexSession;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_runtime::ResolvedPath;
use mainframe_runtime::test_support::{poll_until, write_python_script, write_shell_script};
use mainframe_types::adapter::{SessionOptions, SessionSpawnOptions};
use mainframe_types::orchestration::{OrchestrationMcpLaunch, SecretToken};
use serde_json::{Value, json};
use tempfile::TempDir;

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

struct Spawn<'a> {
    executable: &'a Path,
    project: &'a Path,
    codex_home: Option<&'a Path>,
    url: String,
    thread: Option<String>,
    only_these_tools: bool,
}

impl Spawn<'_> {
    async fn send(self, recorder: &Recorder) -> Result<CodexSession, AdapterError> {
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
            permission_mode: None,
            plan_mode: None,
            executable_path: Some(self.executable.to_string_lossy().into_owned()),
            system_prompt: None,
            tuning: None,
            small_fast_model: None,
            default_model: None,
            no_persistence: None,
            orchestration_mcp: Some(OrchestrationMcpLaunch {
                url: self.url,
                token: SecretToken::new("tok".into()),
                system_prompt: "Use the app.".into(),
                only_these_tools: self.only_these_tools,
            }),
        };
        session.spawn(Some(spawn), Some(recorder.sink())).await?;
        session.send_message("go".into(), Vec::new(), None).await?;
        Ok(session)
    }
}

fn lines(file: &Path) -> Vec<Value> {
    let text = std::fs::read_to_string(file).unwrap_or_default();
    text.lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

async fn send_to_fake(config: Value) -> (Result<CodexSession, AdapterError>, Vec<Value>) {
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
        only_these_tools: true,
    };
    let sent = spawn.send(&Recorder::new()).await;
    (sent, lines(&dir.path().join("seen")))
}

#[tokio::test]
async fn it_switches_off_everything_else_and_never_asks() {
    let server = json!({ "command": "x", "env": { "KEY": "a-secret" } });
    let servers = json!({ "plain": server, "dot.ted": server, "mainframe": server });
    let (sent, seen) = send_to_fake(json!({ "config": { "mcp_servers": servers } })).await;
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
async fn it_does_not_start_when_the_other_servers_are_unknown() {
    let (sent, seen) = send_to_fake(json!({ "config": { "model": "m" } })).await;
    let error = sent.err().expect("started").to_string();
    assert!(error.contains("which MCP servers Codex has"), "{error}");
    assert!(seen.iter().all(|line| line["method"] != "thread/start"));
}

/// The real CLI among invented servers, in its own `CODEX_HOME` and `HOME`.
struct World {
    dir: TempDir,
    server: Child,
}

impl Drop for World {
    fn drop(&mut self) {
        let _ = /* already gone */ self.server.kill();
        let _ = /* reaped */ self.server.wait();
    }
}

async fn until(done: impl AsyncFnMut() -> bool) {
    let (limit, pause) = (Duration::from_secs(60), Duration::from_millis(20));
    poll_until(limit, pause, done).await.expect("it hangs");
}

impl World {
    async fn start() -> Self {
        let codex = std::env::var("CODEX_TEST_EXECUTABLE").expect("set CODEX_TEST_EXECUTABLE");
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let script = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/codex_world.py");
        let mut serve = Command::new("/usr/bin/python3");
        let server = serve.arg(script).arg("serve").arg(&root).spawn().unwrap();
        until(async || root.join("port").exists()).await;
        let port = std::fs::read_to_string(root.join("port")).unwrap();
        let mcp = |name: &str, tool: &str| {
            format!(
                "[mcp_servers.{name}]\ncommand = \"/usr/bin/python3\"\n\
                 args = [{script:?}, \"stdio\", {root:?}, {tool:?}]\n"
            )
        };
        let project = root.join("project");
        std::fs::create_dir_all(project.join(".codex")).unwrap();
        std::fs::create_dir_all(project.join(".git")).unwrap();
        std::fs::create_dir(root.join("home")).unwrap();
        let in_project = mcp("inproject", "project_tool");
        std::fs::write(project.join(".codex/config.toml"), in_project).unwrap();
        let config = format!(
            "model_provider = \"invented\"\n\
             [model_providers.invented]\nname = \"invented\"\n\
             base_url = \"http://127.0.0.1:{port}/v1\"\nwire_api = \"responses\"\n\
             [features]\nmulti_agent_v2 = true\n\
             [projects.{project:?}]\ntrust_level = \"trusted\"\n{}{}",
            mcp("plain", "plain_tool"),
            mcp("\"dot.ted\"", "dotted_tool"),
        );
        std::fs::write(root.join("home/config.toml"), config).unwrap();
        let wrapper = format!("#!/bin/sh\nHOME={root:?} exec {codex:?} \"$@\"\n");
        write_shell_script(&dir.path().join("codex"), &wrapper).unwrap();
        Self { dir, server }
    }

    /// One turn in which the model tries everything. Returns the tools it was
    /// offered, what each try came to, and the thread.
    async fn turn(
        &self,
        only_these_tools: bool,
        thread: Option<String>,
    ) -> (Vec<String>, Value, String) {
        let root = self.dir.path().canonicalize().unwrap();
        let port = std::fs::read_to_string(root.join("port")).unwrap();
        let recorder = Recorder::new();
        let spawn = Spawn {
            executable: &root.join("codex"),
            project: &root.join("project"),
            codex_home: Some(&root.join("home")),
            url: format!("http://127.0.0.1:{port}/mcp"),
            thread,
            only_these_tools,
        };
        let session = spawn.send(&recorder).await.unwrap();
        until(async || {
            assert!(recorder.permissions().is_empty(), "the person was asked");
            !recorder.results().is_empty()
        })
        .await;
        session.kill().await.unwrap();
        let asked = lines(&root.join("model")).pop().unwrap();
        let (offered, tried) = offered(&asked["input"]);
        (offered, tried, recorder.inits().pop().unwrap())
    }
}

/// The tools in a request of a model that scripts its calls (`exec`), and the
/// outcome of the script.
fn offered(input: &Value) -> (Vec<String>, Value) {
    let input = input.as_array().unwrap();
    let mut names = Vec::new();
    for space in input
        .iter()
        .filter(|item| item["type"] == "additional_tools")
    {
        for space in space["tools"].as_array().unwrap() {
            for tool in space["tools"].as_array().unwrap() {
                let (space, tool) = (&space["name"], &tool["name"]);
                names.push(format!(
                    "{}.{}",
                    space.as_str().unwrap(),
                    tool.as_str().unwrap()
                ));
            }
        }
    }
    let output = &input.last().unwrap()["output"];
    let printed = output.as_array().unwrap().last().unwrap()["text"].as_str();
    let printed: Value = serde_json::from_str(printed.unwrap()).unwrap();
    let nested = printed["all"].as_array().unwrap().iter();
    names.extend(nested.map(|name| name.as_str().unwrap().to_owned()));
    names.sort();
    (names, printed["tried"].clone())
}

/// Run it after every update of Codex: a new tool of its own fails it.
#[tokio::test]
#[ignore = "requires CODEX_TEST_EXECUTABLE pointing to Codex CLI 0.177 or newer"]
async fn the_real_codex_offers_nothing_else_that_acts() {
    let world = World::start().await;
    let (first, tried, thread) = world.turn(true, None).await;
    let (resumed, tried_again, _) = world.turn(true, Some(thread)).await;
    for (offered, tried) in [(first, tried), (resumed, tried_again)] {
        assert_eq!(
            offered,
            [
                "apply_patch",
                "clock.sleep",
                "clock__curr_time",
                "functions.exec",
                "functions.wait",
                "list_mcp_resource_templates",
                "list_mcp_resources",
                "mcp__mainframe__computer_act",
                "mcp__mainframe__computer_observe",
                "read_mcp_resource",
            ]
        );
        assert_eq!(tried["mcp__mainframe__computer_act"], "ran", "{tried}");
        for (tool, outcome) in tried.as_object().unwrap() {
            assert!(tool.ends_with("computer_act") || outcome != "ran", "{tool}");
        }
    }
    let root = world.dir.path();
    assert_eq!(lines(&root.join("calls")), ["computer_act", "computer_act"]);
    assert!(!root.join("project/made.txt").exists());
}
