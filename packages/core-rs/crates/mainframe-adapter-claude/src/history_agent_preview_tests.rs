use super::*;
use serde_json::json;

/// The launching message once a child of `steps` steps joined it.
fn reopened(steps: usize, agents: &[(&str, &str)]) -> Value {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("agent-a1.jsonl");
    let record = |n| {
        json!({"type": "assistant", "uuid": format!("c{n}"), "isSidechain": true, "message":
            {"content": [{"type": "tool_use", "id": format!("t{n}"), "name": "Bash", "input": {}}]}})
    };
    let body: String = (0..steps).map(|n| format!("{}\n", record(n))).collect();
    std::fs::write(&path, body).unwrap();
    let launch = json!({"type": "tool_use", "id": "call", "name": "Task", "input": {}});
    let mut message: ChatMessage = serde_json::from_value(json!({
        "id": "parent", "chatId": "c", "type": "assistant", "timestamp": "t", "content": [launch]
    }))
    .unwrap();
    let agents = agents
        .iter()
        .map(|(agent, call)| (agent.to_string(), call.to_string()));
    let files = HashSet::from([path.to_string_lossy().into_owned()]);
    let messages = std::slice::from_mut(&mut message);
    inject(
        messages,
        &agents.collect(),
        &files,
        &Rounds::new(),
        &SkillLookup::new(None),
    );
    let mut message = serde_json::to_value(message).unwrap();
    assert_eq!(message["content"].as_array_mut().unwrap().remove(0), launch);
    message
}

/// Each step is tagged with its call, and its presentation source names the
/// record it came from, as live sends them (#467).
#[test]
fn a_launched_childs_newest_steps_join_its_call() {
    let launched = [("a1", "call")];
    let short = reopened(2, &launched);
    let step = |n| json!({"type": "tool_use", "id": format!("t{n}"), "name": "Bash", "input": {}, "parentToolUseId": "call"});
    assert_eq!(short["content"], json!([step(0), step(1)]));
    let sources = short["metadata"]["presentationSources"]["sources"]
        .as_array()
        .unwrap();
    for (n, source) in sources.iter().enumerate() {
        assert_eq!(source["sourceMessageId"], format!("c{n}"));
        assert_ne!(source["userRecord"], true);
        assert_eq!(source["path"], json!([n + 1]));
    }
    assert_eq!(sources.len(), 2);

    let long = reopened(5_000, &launched);
    let steps = long["content"].as_array().unwrap();
    assert!(
        (STEP_BLOCKS..5_000).contains(&steps.len()),
        "{}",
        steps.len()
    );
    assert_eq!(steps.last(), Some(&step(4_999)));

    assert_eq!(reopened(2, &[])["content"], json!([]), "an unknown child");
}
