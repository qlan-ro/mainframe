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
                step("outer-step", launch("nested-call"))
                    + &receipt("nested-call", "inner")
                    + &step("sibling", launch("sibling-call"))
                    + &receipt("sibling-call", "sibling"),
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
    let (parent, _) = load_discovered_history("session", &files, None, &session.path(""), true)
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
async fn nested_fork_omits_its_launch_and_appended_receipt_by_native_id() {
    let session = Session::new();
    let path = session.path("session/subagents/agent-inner.jsonl");
    let mut child = std::fs::File::create(path).unwrap();
    let marker = json!({"type":"fork-context-ref","agentId":"inner"});
    let dispatch = json!({"type":"assistant","isSidechain":true,"agentId":"inner",
        "message":{"id":"msg_8","content":[launch("local"),launch("nested-call")]}});
    writeln!(child, "{marker}\n{dispatch}").unwrap();
    let first = load(session.discover().await, "inner").unwrap();
    assert_eq!(json!(first[0].content), json!([launch("local")]));

    let prompt = json!({"type":"text","text":"prompt"});
    let result = json!({"type":"user","isSidechain":true,"agentId":"inner","message":{
        "content":[{"type":"tool_result","tool_use_id":"nested-call","content":"copy"},prompt]}});
    let answer = json!({"type":"text","text":"Nested answer"});
    let reply = json!({"type":"assistant","isSidechain":true,"agentId":"inner",
        "message":{"id":"msg_9","content":[answer]}});
    writeln!(child, "{result}\n{reply}").unwrap();
    let rows = load(session.discover().await, "inner").unwrap();
    let blocks: Vec<_> = rows.iter().flat_map(|row| &row.content).collect();
    assert_eq!(json!(blocks), json!([launch("local"), prompt, answer]));
}

#[tokio::test]
async fn unresolved_fork_reuses_unchanged_sources_until_a_nested_receipt_arrives() {
    let session = Session::new();
    let outer = session.path("session/subagents/agent-outer.jsonl");
    let child = session.path("session/subagents/agent-inner.jsonl");
    let marker = json!({"type":"fork-context-ref","agentId":"inner"});
    let copy = step("copy", launch("nested-call"));
    let reply = step("reply", json!({"type":"text","text":"answer"}));
    std::fs::write(&child, format!("{marker}\n{copy}{reply}")).unwrap();
    std::fs::write(&outer, receipt("other", "child-0")).unwrap();
    let path = |n| session.path(&format!("session/subagents/agent-child-{n}.jsonl"));
    for n in 0..8 {
        std::fs::write(
            path(n),
            receipt(&format!("next-{n}"), &format!("child-{}", n + 1)),
        )
        .unwrap();
    }
    let first = load(session.discover().await, "inner").unwrap();
    reader::take_opened_paths();
    let again = load(session.discover().await, "inner").unwrap();
    assert_eq!(reader::take_opened_paths(), Vec::<String>::new());
    assert_eq!(first, again);

    let missing = path(8);
    std::fs::write(&missing, step("launch", launch("nested-call"))).unwrap();
    load(session.discover().await, "inner").unwrap();
    let opened = reader::take_opened_paths();
    assert!(opened.contains(&missing));
    assert!(!opened.contains(&session.path("session.jsonl")));
    let mut parent = std::fs::OpenOptions::new()
        .append(true)
        .open(missing)
        .unwrap();
    parent
        .write_all(receipt("nested-call", "inner").as_bytes())
        .unwrap();
    let mut child = std::fs::OpenOptions::new()
        .append(true)
        .open(child)
        .unwrap();
    child
        .write_all(step("later", launch("distinct")).as_bytes())
        .unwrap();
    let rows = load(session.discover().await, "inner").unwrap();
    assert_eq!(
        rows.iter().map(|row| row.id.as_str()).collect::<Vec<_>>(),
        ["reply", "later"]
    );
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

#[tokio::test]
async fn reopened_child_skill_reads_use_the_parent_project() {
    let session = Session::new();
    let root = crate::skill_path::versioned_plugin("/owner");
    let command = "<command-name>tools:pdf</command-name>";
    let raw = format!(
        "{command}\nBase directory for this skill: {}\nInjected",
        root.display()
    );
    let record =
        |content: Value| json!({"type":"user","cwd":"/owner","message":{"content":content}});
    let injection = record(json!([{"type":"text","text":raw}]));
    let typed = record(json!(command));
    std::fs::write(
        session.path("session/subagents/agent-outer.jsonl"),
        format!("{injection}\n{typed}\n"),
    )
    .unwrap();
    for (project, expected) in [
        ("/owner", vec!["Injected", "Read PDFs"]),
        ("/other", vec![]),
    ] {
        let path = session.path("session.jsonl");
        let rows = load_history("session", project, Some(&path)).await.unwrap();
        let content = json!(rows[0].content);
        let blocks = content.as_array().unwrap();
        assert_eq!(blocks.len(), 1 + expected.len(), "{project}: {blocks:?}");
        for (block, body) in blocks[1..].iter().zip(expected) {
            assert_eq!(block["type"], "skill_loaded");
            assert_eq!(
                block["path"],
                json!(root.canonicalize().unwrap().join("SKILL.md"))
            );
            assert_eq!(block["content"], body);
        }
    }
}
