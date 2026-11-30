use super::*;
use mainframe_types::chat::ChatMessageType;
use serde_json::json;

fn parent() -> ChatMessage {
    serde_json::from_value(json!({
        "id": "msg_parent", "chatId": "c", "type": "assistant", "timestamp": "t",
        "content": [{"type": "tool_use", "id": "call", "name": "Task", "input": {}}]
    }))
    .unwrap()
}

fn record(n: usize) -> String {
    json!({"type": "assistant", "uuid": format!("c{n}"), "isSidechain": true,
        "message": {"id": format!("m{n}"), "content": [
            {"type": "tool_use", "id": format!("t{n}"), "name": "Bash", "input": {"n": n}}]}})
    .to_string()
}

fn child_file(dir: &Path, lines: usize) -> HashSet<String> {
    let path = dir.join("agent-a1.jsonl");
    let body: String = (0..lines).map(|n| record(n) + "\n").collect();
    std::fs::write(&path, body).unwrap();
    [path.to_str().unwrap().to_string()].into_iter().collect()
}

fn calls(message: &ChatMessage) -> Vec<String> {
    message
        .content
        .iter()
        .filter_map(|block| match block {
            MessageContent::Node(MessageContentNode::ToolUse {
                id,
                parent_tool_use_id: Some(parent),
                ..
            }) if parent == "call" => Some(id.clone()),
            _ => None,
        })
        .collect()
}

#[test]
fn a_short_child_is_appended_whole_tagged_with_its_call() {
    let dir = tempfile::tempdir().unwrap();
    let files = child_file(dir.path(), 3);
    let agents = HashMap::from([("a1".to_string(), "call".to_string())]);
    let mut rows = vec![parent()];
    inject(&mut rows, &agents, &files, &Rounds::new());
    assert_eq!(rows[0].r#type, ChatMessageType::Assistant);
    assert_eq!(calls(&rows[0]), ["t0", "t1", "t2"]);
}

#[test]
fn a_long_child_contributes_only_its_newest_steps() {
    let dir = tempfile::tempdir().unwrap();
    let files = child_file(dir.path(), 5_000);
    let agents = HashMap::from([("a1".to_string(), "call".to_string())]);
    let mut rows = vec![parent()];
    inject(&mut rows, &agents, &files, &Rounds::new());
    let got = calls(&rows[0]);
    assert!(
        got.len() >= STEP_BLOCKS && got.len() < 5_000,
        "{}",
        got.len()
    );
    assert_eq!(got.last().map(String::as_str), Some("t4999"));
}

#[test]
fn an_unmapped_child_is_never_opened() {
    let dir = tempfile::tempdir().unwrap();
    let files = child_file(dir.path(), 3);
    let mut rows = vec![parent()];
    inject(&mut rows, &HashMap::new(), &files, &Rounds::new());
    assert!(calls(&rows[0]).is_empty());
}

/// A launch round's records keep their identity and role, as live sends them
/// (#467): each block's presentation source names its record.
#[test]
fn a_launch_rounds_records_keep_their_identity() {
    let dir = tempfile::tempdir().unwrap();
    let files = child_file(dir.path(), 2);
    let agents = HashMap::from([("a1".to_string(), "call".to_string())]);
    let mut rows = vec![parent()];
    inject(&mut rows, &agents, &files, &Rounds::new());
    let meta = rows[0].metadata.as_ref().unwrap();
    let sources: Vec<(String, bool, Value)> = meta["presentationSources"]["sources"]
        .as_array()
        .unwrap()
        .iter()
        .map(|source| {
            let id = source["sourceMessageId"].as_str().unwrap().to_string();
            (id, source["userRecord"] == true, source["path"].clone())
        })
        .collect();
    assert_eq!(
        sources,
        [
            ("c0".to_string(), false, json!([1])),
            ("c1".to_string(), false, json!([2]))
        ]
    );
}
