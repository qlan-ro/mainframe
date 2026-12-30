use super::*;
use serde_json::{Value, json};

fn output_record(kind: &str, call_id: &str, output: Value) -> Value {
    let payload = json!({ "type": kind, "call_id": call_id, "output": output });
    json!({ "type": "response_item", "payload": payload })
}

#[tokio::test]
async fn finds_the_output_recorded_for_a_call() {
    let shell = "Chunk ID: 1\nProcess exited with code 0\nOutput:\nFULL OUTPUT";
    let part = |text: &str| json!({ "type": "output_text", "text": text });
    let call = json!({ "type": "function_call", "call_id": "unanswered", "arguments": "{}" });
    let torn = r#"{"type": "response_item", "payload": {"type": "function_call_out"#;
    let lines = [
        json!({ "type": "session_meta", "payload": { "id": "s1" } }).to_string(),
        output_record("function_call_output", "shell", json!(shell)).to_string(),
        output_record(
            "custom_tool_call_output",
            "blocks",
            json!([part("A"), part("B")]),
        )
        .to_string(),
        json!({ "type": "response_item", "payload": call }).to_string(),
        output_record("function_call_output", "other", json!("other")).to_string(),
        torn.into(),
    ];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("rollout.jsonl");
    std::fs::write(&path, lines.join("\n")).unwrap();
    for (file, call, expected) in [
        (path.to_str().unwrap(), "shell", Some("FULL OUTPUT")),
        (path.to_str().unwrap(), "blocks", Some("AB")),
        (path.to_str().unwrap(), "unanswered", None),
        (path.to_str().unwrap(), "other", Some("other")),
        ("/nonexistent/rollout.jsonl", "shell", None),
    ] {
        let output = read_tool_result_from_rollout(file, call).await;
        assert_eq!(output.as_deref(), expected, "{file} {call}");
    }
}

#[tokio::test]
async fn reads_a_rollout_codex_compressed_after_its_path_was_stored() {
    use async_compression::tokio::write::ZstdEncoder;
    use tokio::io::AsyncWriteExt;

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("rollout.jsonl");
    let record = output_record("function_call_output", "call_1", json!("FULL"));
    let mut writer = ZstdEncoder::new(Vec::new());
    let line = format!("{record}\n");
    writer.write_all(line.as_bytes()).await.unwrap();
    writer.shutdown().await.unwrap();
    std::fs::write(path.with_extension("jsonl.zst"), writer.into_inner()).unwrap();

    let output = read_tool_result_from_rollout(path.to_str().unwrap(), "call_1").await;
    assert_eq!(output.as_deref(), Some("FULL"));
}

#[tokio::test]
async fn expanding_the_row_reads_no_more_from_the_rollout() {
    let text = "[mainframe computer] Pressed Save in Notes\n\n{\"value\":\"hunter2\"}";
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("rollout.jsonl");
    let blocks = json!([
        { "type": "input_text", "text": "Wall time: 0.1 seconds\nOutput:" },
        { "type": "input_text", "text": text },
        { "type": "input_image", "image_url": "data:image/png;base64,PIXELS" }
    ]);
    let string = json!(format!(
        "Wall time: 0.1 seconds\nOutput:\n{}",
        json!([{ "type": "text", "text": text }])
    ));
    for output in [blocks, string] {
        let record = json!({ "type": "response_item", "payload": {
            "type": "function_call_output", "call_id": "call_1", "output": output } });
        std::fs::write(&path, format!("{record}\n")).unwrap();
        let expanded = read_tool_result_from_rollout(path.to_str().unwrap(), "call_1").await;
        assert_eq!(expanded.as_deref(), Some("Pressed Save in Notes"));
    }
}

#[tokio::test]
async fn another_tools_output_with_the_same_words_is_read_whole() {
    let text = "[mainframe computer] Looked at Notes\nand more";
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("rollout.jsonl");
    for (namespace, name, expected) in [
        ("mcp__other", "computer_observe", text),
        ("", "read_file", text),
        ("mcp__mainframe", "computer_observe", "Looked at Notes"),
    ] {
        let call = json!({ "type": "function_call", "call_id": "call_1",
            "namespace": namespace, "name": name, "arguments": "{}" });
        let call = json!({ "type": "response_item", "payload": call });
        let output = output_record("function_call_output", "call_1", json!(text));
        std::fs::write(&path, format!("{call}\n{output}\n")).unwrap();
        let read = read_tool_result_from_rollout(path.to_str().unwrap(), "call_1").await;
        assert_eq!(read.as_deref(), Some(expected), "{namespace} {name}");
    }
}
