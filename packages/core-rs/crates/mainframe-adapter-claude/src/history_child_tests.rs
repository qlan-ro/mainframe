//! Sub-agent and workflow-agent transcripts: resolving, caching and reading
//! only what a live transcript appends.

use super::*;
use std::io::Write;

#[tokio::test]
async fn saved_child_exposes_nested_call_facts_and_resolves_its_tool_id() {
    let root = tempfile::tempdir().unwrap();
    let children = root.path().join("session/subagents");
    std::fs::create_dir_all(&children).unwrap();
    std::fs::write(root.path().join("session.jsonl"), "{}").unwrap();
    std::fs::write(children.join("agent-outer.jsonl"), concat!(
        r#"{"type":"assistant","uuid":"outer-step","message":{"content":[{"type":"tool_use","id":"nested-call","name":"Agent","input":{}}]}}"#,
        "\n",
        r#"{"type":"user","uuid":"receipt","toolUseResult":{"agentId":"inner","status":"completed"},"message":{"content":[{"type":"tool_result","tool_use_id":"nested-call","content":"done"}]}}"#,
    )).unwrap();
    std::fs::write(children.join("agent-inner.jsonl"),
        r#"{"type":"assistant","uuid":"inner-step","message":{"content":[{"type":"text","text":"Nested answer"}]}}"#,
    ).unwrap();
    let discover = || discover_session_jsonl_files_in_dir("session", root.path().to_str().unwrap());
    std::fs::write(children.join("agent-unrelated.jsonl"), "{}").unwrap();
    reader::take_opened_paths();
    let outer = load(discover().await, "outer").unwrap();
    assert_eq!(
        outer[0].metadata.as_ref().unwrap()["subagentFacts"]["nested-call"]["status"],
        "completed"
    );
    let discovered = discover().await;
    let facts = &outer[0].metadata.as_ref().unwrap()["subagentFacts"]["nested-call"];
    let nested = load(discovered, facts["nativeAgentId"].as_str().unwrap()).unwrap();
    let opened = reader::take_opened_paths();
    assert_eq!(
        opened,
        ["agent-outer.jsonl", "agent-inner.jsonl"].map(|name| children
            .join(name)
            .to_str()
            .unwrap()
            .to_owned())
    );
    assert!(matches!(
        load(discover().await, ""),
        Err(AdapterError::Unavailable(_))
    ));
    assert!(matches!(
        load(discover().await, "nested-call"),
        Err(AdapterError::Unavailable(_))
    ));
    assert_eq!(
        reader::take_opened_paths(),
        [root.path().join("session.jsonl").to_str().unwrap()]
    );
    assert_eq!(nested[0].id, "inner-step");
}

#[tokio::test]
async fn a_workflow_agent_transcript_loads_by_its_path_and_a_missing_one_is_an_error() {
    let root = tempfile::tempdir().unwrap();
    let run = root.path().join("session/subagents/workflows/wf_run-1");
    std::fs::create_dir_all(&run).unwrap();
    let path = run.join("agent-abc123.jsonl");
    std::fs::write(&path, concat!(
        r#"{"type":"user","uuid":"prompt","isSidechain":true,"message":{"role":"user","content":"Do the review"}}"#,
        "\n",
        r#"{"type":"assistant","uuid":"step","message":{"role":"assistant","content":[{"type":"text","text":"Reviewed"}]}}"#,
    )).unwrap();
    let rows = crate::history::load_workflow_agent(path).await.unwrap();
    assert_eq!(
        rows.iter().map(|row| row.id.as_str()).collect::<Vec<_>>(),
        ["prompt", "step"]
    );
    assert!(
        crate::history::load_workflow_agent(run.join("agent-gone.jsonl"))
            .await
            .is_err()
    );
}

#[tokio::test]
async fn page_after_a_parent_read_opens_only_the_child_file() {
    let root = tempfile::tempdir().unwrap();
    let children = root.path().join("session/subagents");
    std::fs::create_dir_all(&children).unwrap();
    std::fs::write(root.path().join("session.jsonl"), concat!(
        r#"{"type":"assistant","uuid":"call-step","message":{"content":[{"type":"tool_use","id":"agent-call","name":"Agent","input":{}}]}}"#,
        "\n",
        r#"{"type":"user","uuid":"receipt","toolUseResult":{"agentId":"worker","status":"completed"},"message":{"content":[{"type":"tool_result","tool_use_id":"agent-call","content":"done"}]}}"#,
    )).unwrap();
    let child = children.join("agent-worker.jsonl");
    std::fs::write(&child,
        r#"{"type":"assistant","uuid":"worker-step","message":{"content":[{"type":"text","text":"Child answer"}]}}"#,
    ).unwrap();
    let base = root.path().to_str().unwrap();
    let discovered = discover_session_jsonl_files_in_dir("session", base).await;
    let (parent, _) = load_discovered_history("session", &discovered, base, true)
        .await
        .unwrap();
    let facts = &parent[0].metadata.as_ref().unwrap()["subagentFacts"]["agent-call"];
    assert_eq!(facts["nativeAgentId"], "worker");
    reader::take_opened_paths();
    let rows = load(discovered, facts["nativeAgentId"].as_str().unwrap()).unwrap();
    assert_eq!(rows[0].id, "worker-step");
    assert_eq!(
        reader::take_opened_paths(),
        [child.to_str().unwrap().to_owned()]
    );
}

#[tokio::test]
async fn a_tool_call_id_scans_the_parent_once_per_version() {
    let root = tempfile::tempdir().unwrap();
    let children = root.path().join("session/subagents");
    std::fs::create_dir_all(&children).unwrap();
    let parent = root.path().join("session.jsonl");
    let receipt = |call: &str, agent: &str| {
        serde_json::json!({"type":"user","uuid":format!("receipt-{call}"),
            "toolUseResult":{"agentId":agent,"status":"completed"},
            "message":{"content":[{"type":"tool_result","tool_use_id":call,"content":"done"}]}})
        .to_string()
    };
    std::fs::write(
        &parent,
        format!(
            "{}\n{}\n",
            receipt("call-a", "worker"),
            receipt("call-b", "gone")
        ),
    )
    .unwrap();
    std::fs::write(children.join("agent-worker.jsonl"),
        r#"{"type":"assistant","uuid":"worker-step","message":{"content":[{"type":"text","text":"Child answer"}]}}"#,
    ).unwrap();
    let discover = || discover_session_jsonl_files_in_dir("session", root.path().to_str().unwrap());
    let parent_path = parent.to_str().unwrap().to_owned();
    reader::take_opened_paths();
    assert_eq!(
        load(discover().await, "call-a").unwrap()[0].id,
        "worker-step"
    );
    assert!(reader::take_opened_paths().contains(&parent_path));
    // Later images and expands: the memo answers, the child comes from the cache.
    load(discover().await, "call-a").unwrap();
    // An agent the parent names but whose file is gone, and its call: no scan.
    for id in ["gone", "call-b"] {
        assert!(matches!(
            load(discover().await, id),
            Err(AdapterError::Unavailable(_))
        ));
    }
    assert!(reader::take_opened_paths().is_empty());
    // The parent grew: its mapping is read again, once.
    let mut file = std::fs::OpenOptions::new()
        .append(true)
        .open(&parent)
        .unwrap();
    writeln!(file, "{}", receipt("call-c", "other")).unwrap();
    load(discover().await, "call-a").unwrap();
    load(discover().await, "call-a").unwrap();
    assert_eq!(reader::take_opened_paths(), [parent_path]);
}

#[test]
fn child_cache_reuses_parsed_messages_and_invalidates_on_append() {
    fn line(id: &str) -> String {
        serde_json::json!({"type":"assistant","uuid":id,"message":
            {"id":id,"content":[{"type":"text","text":"Synthetic child message"}]}})
        .to_string()
    }
    let mut file = tempfile::NamedTempFile::new().unwrap();
    writeln!(file, "{}", line("one")).unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    let first = read(path.clone()).unwrap();
    assert_eq!(first.len(), 1);
    assert!(Arc::ptr_eq(&first, &read(path.clone()).unwrap()));
    writeln!(file, "{}", line("two")).unwrap();
    let second = read(path).unwrap();
    assert_eq!(second.len(), 2);
    assert!(!Arc::ptr_eq(&first, &second));
}

fn synthetic_line(id: &str) -> String {
    serde_json::json!({"type":"assistant","uuid":id,"message":
        {"id":id,"content":[{"type":"text","text":"Synthetic child message"}]}})
    .to_string()
}

#[test]
fn a_growing_transcript_is_read_once_then_only_its_appends() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    for index in 0..200 {
        writeln!(file, "{}", synthetic_line(&format!("step-{index}"))).unwrap();
    }
    let path = file.path().to_str().unwrap().to_owned();
    reader::take_read_bytes();
    assert_eq!(read(path.clone()).unwrap().len(), 200);
    let whole = reader::take_read_bytes();
    assert!(whole as u64 >= file.as_file().metadata().unwrap().len());

    let appended = format!("{}\n", synthetic_line("step-200"));
    write!(file, "{appended}").unwrap();
    let rows = read(path.clone()).unwrap();
    let after_append = reader::take_read_bytes();
    assert_eq!(rows.len(), 201);
    assert_eq!(rows[200].id, "step-200");
    // The append, plus the few bytes that tell it from a rewrite.
    assert!(
        after_append <= appended.len() + 64,
        "read {after_append} bytes for a {}-byte append of a {whole}-byte file",
        appended.len()
    );
}

#[test]
fn an_append_updates_the_facts_of_rows_read_before_it() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    writeln!(
        file,
        "{}",
        serde_json::json!({"type":"assistant","uuid":"call-step","message":
        {"content":[{"type":"tool_use","id":"nested-call","name":"Agent","input":{}}]}})
    )
    .unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    let before = read(path.clone()).unwrap();
    let status = |rows: &Messages| {
        rows[0]
            .metadata
            .as_ref()
            .and_then(|meta| meta.get("subagentFacts"))
            .map(|facts| facts["nested-call"]["status"].clone())
    };
    assert_ne!(status(&before), Some(serde_json::json!("completed")));
    writeln!(file, "{}", serde_json::json!({"type":"user","uuid":"receipt",
        "toolUseResult":{"agentId":"inner","status":"completed"},
        "message":{"content":[{"type":"tool_result","tool_use_id":"nested-call","content":"done"}]}})).unwrap();
    assert_eq!(
        status(&read(path).unwrap()),
        Some(serde_json::json!("completed"))
    );
}

#[test]
fn a_rewritten_transcript_is_read_again_from_the_start() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    writeln!(file, "{}", synthetic_line("old-a")).unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    assert_eq!(read(path.clone()).unwrap()[0].id, "old-a");
    std::fs::write(
        &path,
        format!("{}\n{}\n", synthetic_line("new-a"), synthetic_line("new-b")),
    )
    .unwrap();
    let rows = read(path).unwrap();
    assert_eq!(
        rows.iter().map(|row| row.id.as_str()).collect::<Vec<_>>(),
        ["new-a", "new-b"]
    );
}

#[test]
fn a_torn_last_line_is_read_once_it_is_whole() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    let line = synthetic_line("torn");
    writeln!(file, "{}", synthetic_line("whole")).unwrap();
    write!(file, "{}", &line[..20]).unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    assert_eq!(read(path.clone()).unwrap().len(), 1);
    writeln!(file, "{}", &line[20..]).unwrap();
    let rows = read(path).unwrap();
    assert_eq!(
        rows.iter().map(|row| row.id.as_str()).collect::<Vec<_>>(),
        ["whole", "torn"]
    );
}
