use super::*;
use mainframe_types::chat::MessageContentNode;
use mainframe_types::content::LeafContent;
use serde_json::json;
use std::io::Write;

fn call(id: &str) -> Value {
    json!({"type":"tool_use","name":"Agent","id":id,"input":{}})
}

fn result(id: &str, body: &str) -> Value {
    json!({"type":"tool_result","tool_use_id":id,"content":body})
}

fn parent() -> [Value; 2] {
    [
        json!({"type":"assistant","message":{"id":"msg_8","content":[call("toolu_8")]}}),
        json!({"type":"user","toolUseResult":{"agentId":"F","status":"async_launched"},
            "message":{"content":[result("toolu_8","original")]}}),
    ]
}

fn fork() -> [Value; 4] {
    [
        json!({"type":"fork-context-ref","agentId":"F"}),
        json!({"type":"assistant","isSidechain":true,"agentId":"F",
            "message":{"id":"msg_8","content":[call("toolu_8")]}}),
        json!({"type":"user","isSidechain":true,"agentId":"F","message":{
            "content":[result("toolu_8","copy"),{"type":"text","text":"prompt"}]}}),
        json!({"type":"assistant","isSidechain":true,"agentId":"F",
            "message":{"id":"msg_9","content":[{"type":"text","text":"reply"}]}}),
    ]
}

fn fixture(records: &[Value]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let children = dir.path().join("session/subagents");
    std::fs::create_dir_all(&children).unwrap();
    let lines = |entries: &[Value]| {
        entries
            .iter()
            .map(|row| format!("{row}\n"))
            .collect::<String>()
    };
    std::fs::write(dir.path().join("session.jsonl"), lines(&parent())).unwrap();
    std::fs::write(children.join("agent-F.jsonl"), lines(records)).unwrap();
    dir
}

fn blocks(rows: &[ChatMessage]) -> Vec<String> {
    rows.iter()
        .flat_map(|row| &row.content)
        .map(|block| match block {
            MessageContent::Node(MessageContentNode::ToolUse {
                id,
                parent_tool_use_id,
                ..
            }) => {
                assert_ne!(parent_tool_use_id.as_ref(), Some(id));
                format!("call {id}")
            }
            MessageContent::Node(MessageContentNode::ToolResult {
                tool_use_id,
                content,
                ..
            }) => {
                format!("{tool_use_id} {content}")
            }
            MessageContent::Leaf(LeafContent::Text { text, .. }) => text.clone(),
            other => panic!("unexpected block {other:?}"),
        })
        .collect()
}

#[tokio::test]
async fn fork_preview_keeps_one_dispatch_and_the_original_result() {
    let dir = fixture(&fork());
    let rows = load_history_in_dir("session", dir.path().to_str().unwrap())
        .await
        .unwrap();
    assert_eq!(
        blocks(&rows),
        ["call toolu_8", "prompt", "reply", "toolu_8 original"]
    );
}

#[tokio::test]
async fn expanded_fork_keeps_mixed_siblings_across_appends() {
    let mut records = fork();
    records[1]["message"]["content"] = json!([call("nested"), call("toolu_8")]);
    records[2]["message"]["content"]
        .as_array_mut()
        .unwrap()
        .insert(1, result("nested", "done"));
    let dir = fixture(&records[..2]);
    let root = dir.path().to_str().unwrap();
    let files = discover_session_jsonl_files_in_dir("session", root).await;
    let first = load_child(files, "F").unwrap();
    assert_eq!(blocks(&first), ["call nested"]);

    let mut file = std::fs::OpenOptions::new()
        .append(true)
        .open(dir.path().join("session/subagents/agent-F.jsonl"))
        .unwrap();
    writeln!(file, "{}\n{}", records[2], records[3]).unwrap();
    let preview = load_history_in_dir("session", root).await.unwrap();
    assert_eq!(
        blocks(&preview),
        [
            "call toolu_8",
            "call nested",
            "nested done",
            "prompt",
            "reply",
            "toolu_8 original"
        ]
    );
    for id in ["toolu_8", "F"] {
        let files = discover_session_jsonl_files_in_dir("session", root).await;
        let rows = load_child(files, id).unwrap();
        assert_eq!(
            blocks(&rows),
            ["call nested", "nested done", "prompt", "reply"]
        );
    }
}

#[test]
fn inline_fork_respects_explicit_and_mapped_parents() {
    for explicit in [false, true] {
        let mut history = HistoryLoad::default();
        for entry in parent() {
            history.entry(&entry, "session", false);
        }
        let mut records = fork();
        records[1]["message"]["content"] = json!([call("nested"), call("toolu_8")]);
        records[2]["message"]["content"] =
            json!([result("nested", "done"), result("toolu_8", "copy")]);
        for mut entry in records {
            if explicit {
                entry["agentId"] = json!("unknown");
                entry["parentToolUseID"] = json!("toolu_8");
            }
            history.entry(&entry, "session", true);
        }
        assert_eq!(
            blocks(&history.finish()),
            [
                "call toolu_8",
                "call nested",
                "nested done",
                "reply",
                "toolu_8 original"
            ]
        );
    }
}

#[tokio::test]
async fn a_late_parent_result_resolves_an_already_opened_fork() {
    let dir = fixture(&fork());
    let root = dir.path().to_str().unwrap();
    let path = dir.path().join("session.jsonl");
    let [launch, receipt] = parent();
    std::fs::write(&path, format!("{launch}\n")).unwrap();
    let files = discover_session_jsonl_files_in_dir("session", root).await;
    let first = load_child(files, "F").unwrap();
    assert_eq!(blocks(&first).last().unwrap(), "reply");

    std::fs::write(path, format!("{launch}\n{receipt}\n")).unwrap();
    let files = discover_session_jsonl_files_in_dir("session", root).await;
    let rows = load_child(files, "F").unwrap();
    assert_eq!(blocks(&rows), ["prompt", "reply"]);
    assert_eq!(rows[0].r#type, ChatMessageType::User);
}
