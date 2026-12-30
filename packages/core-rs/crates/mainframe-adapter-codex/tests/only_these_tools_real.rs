//! What the real Codex CLI offers a session that may only use Mainframe's tools.
#![cfg(unix)]

use std::process::{Child, Command};
use std::time::Duration;

use mainframe_adapter_api::AdapterSession;
use mainframe_runtime::test_support::{poll_until, write_shell_script};
use serde_json::Value;
use tempfile::TempDir;

use crate::common::Recorder;
use crate::only_these_tools::{Spawn, lines};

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
    async fn turn(&self, thread: Option<String>) -> (Vec<String>, Value, String) {
        let root = self.dir.path().canonicalize().unwrap();
        let port = std::fs::read_to_string(root.join("port")).unwrap();
        let recorder = Recorder::new();
        let spawn = Spawn {
            executable: &root.join("codex"),
            project: &root.join("project"),
            codex_home: Some(&root.join("home")),
            url: format!("http://127.0.0.1:{port}/mcp"),
            thread,
            read_only: false,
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
    let (first, tried, thread) = world.turn(None).await;
    let (resumed, tried_again, _) = world.turn(Some(thread)).await;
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
