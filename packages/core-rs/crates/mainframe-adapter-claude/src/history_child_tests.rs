//! Sub-agent and workflow-agent transcripts: resolving, caching and reading
//! them by path.

use super::*;
use serde_json::json;
use std::io::Write;

fn receipt(call: &str, agent: &str) -> String {
    let result = json!({"type": "tool_result", "tool_use_id": call, "content": "done"});
    let record = json!({"type": "user", "uuid": format!("receipt-{call}"), "message": {"content": [result]},
        "toolUseResult": {"agentId": agent, "status": "completed"}});
    format!("{record}\n")
}

fn step(uuid: &str, block: Value) -> String {
    let record = json!({"type": "assistant", "uuid": uuid, "message": {"content": [block]}});
    format!("{record}\n")
}

fn launch(call: &str) -> Value {
    json!({"type": "tool_use", "id": call, "name": "Agent", "input": {}})
}

/// A session that launched `outer`, which launched `inner`, and `gone`, whose
/// transcript is missing.
struct Session(tempfile::TempDir);

impl Session {
    fn new() -> Self {
        let session = Self(tempfile::tempdir().unwrap());
        let answer = json!({"type": "text", "text": "Nested answer"});
        for (file, text) in [
            (
                "session.jsonl",
                step("launch", launch("call"))
                    + &receipt("call", "outer")
                    + &receipt("lost-call", "gone"),
            ),
            (
                "session/subagents/agent-outer.jsonl",
                step("outer-step", launch("nested-call")) + &receipt("nested-call", "inner"),
            ),
            (
                "session/subagents/agent-inner.jsonl",
                step("inner-step", answer),
            ),
            ("session/subagents/agent-unrelated.jsonl", "{}".into()),
        ] {
            let path = session.path(file);
            std::fs::create_dir_all(Path::new(&path).parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        reader::take_opened_paths();
        session
    }

    fn path(&self, file: &str) -> String {
        self.0.path().join(file).to_string_lossy().into_owned()
    }

    async fn discover(&self) -> DiscoveredFiles {
        discover_session_jsonl_files_in_dir("session", &self.path("")).await
    }

    /// The first row's id, or `None` when the child is unavailable.
    async fn load(&self, id: &str) -> Option<String> {
        match load(self.discover().await, id) {
            Ok(rows) => Some(rows[0].id.clone()),
            Err(AdapterError::Unavailable(_)) => None,
            Err(error) => panic!("{id}: {error}"),
        }
    }
}

#[tokio::test]
async fn facts_name_each_nested_child_and_opening_one_reads_only_its_file() {
    let session = Session::new();
    let files = session.discover().await;
    let (parent, _) = load_discovered_history("session", &files, &session.path(""), true)
        .await
        .unwrap();
    let facts = |rows: &[ChatMessage]| rows[0].metadata.as_ref().unwrap()["subagentFacts"].clone();
    assert_eq!(facts(&parent)["call"]["nativeAgentId"], "outer");
    reader::take_opened_paths();

    let outer = load(files, "outer").unwrap();
    let nested = &facts(&outer)["nested-call"];
    assert_eq!(nested["status"], "completed");
    assert_eq!(nested["nativeAgentId"], "inner");
    assert_eq!(session.load("inner").await.unwrap(), "inner-step");
    assert_eq!(session.load("").await, None);
    let opened = ["outer", "inner"]
        .map(|agent| session.path(&format!("session/subagents/agent-{agent}.jsonl")));
    assert_eq!(reader::take_opened_paths(), opened);
}

#[tokio::test]
async fn a_tool_call_id_scans_the_parent_once_per_version() {
    let session = Session::new();
    let parent = session.path("session.jsonl");
    assert_eq!(session.load("call").await.unwrap(), "outer-step");
    assert!(reader::take_opened_paths().contains(&parent));
    for (id, expected) in [
        ("call", Some("outer-step")),
        ("gone", None),
        ("lost-call", None),
        ("nested-call", None),
    ] {
        assert_eq!(session.load(id).await.as_deref(), expected, "{id}");
    }
    assert!(reader::take_opened_paths().is_empty());

    let mut file = std::fs::OpenOptions::new()
        .append(true)
        .open(&parent)
        .unwrap();
    file.write_all(receipt("later-call", "other").as_bytes())
        .unwrap();
    for _ in 0..2 {
        assert_eq!(session.load("call").await.unwrap(), "outer-step");
    }
    assert_eq!(reader::take_opened_paths(), [parent]);
}

#[tokio::test]
async fn a_workflow_agent_transcript_loads_by_its_path_and_a_missing_one_is_an_error() {
    let run = tempfile::tempdir().unwrap();
    let path = run.path().join("agent-abc123.jsonl");
    let prompt = json!({"type": "user", "uuid": "prompt", "isSidechain": true, "message": {"role": "user", "content": "Do the review"}});
    let reviewed = step("step", json!({"type": "text", "text": "Reviewed"}));
    std::fs::write(&path, format!("{prompt}\n{reviewed}")).unwrap();
    let rows = crate::history::load_workflow_agent(path).await.unwrap();
    assert_eq!(
        rows.iter().map(|row| row.id.as_str()).collect::<Vec<_>>(),
        ["prompt", "step"]
    );
    let missing = run.path().join("agent-gone.jsonl");
    assert!(crate::history::load_workflow_agent(missing).await.is_err());
}
