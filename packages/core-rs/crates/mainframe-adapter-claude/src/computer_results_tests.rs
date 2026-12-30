use serde_json::json;

use super::*;
use crate::messages::read_tool_result_from_jsonl::read_tool_result_from_jsonl;

const LOOK: &str = "[mainframe computer] Looked at Notes\n\n{\"value\":\"hunter2\"}";
const OURS: &str = "mcp__mainframe__computer_observe";

fn call(name: &str) -> Value {
    json!({ "type": "assistant", "uuid": "u1", "message": { "role": "assistant", "content": [
        { "type": "tool_use", "id": "toolu_1", "name": name, "input": {} }] } })
}

fn result(content: &Value, is_error: bool) -> Value {
    json!({ "type": "user", "uuid": "u2", "toolUseResult": content,
        "message": { "role": "user", "content": [{ "type": "tool_result",
            "tool_use_id": "toolu_1", "content": content, "is_error": is_error }] } })
}

fn image(text: &str) -> Value {
    json!([{ "type": "text", "text": text }, { "type": "image", "source":
        { "type": "base64", "media_type": "image/png", "data": "PIXELS" } }])
}

fn screened(name: Option<&str>, content: &Value, is_error: bool) -> String {
    let mut calls = ToolCalls::default();
    if let Some(name) = name {
        calls.screen(&call(name));
    }
    calls.screen(&result(content, is_error)).to_string()
}

#[test]
fn our_result_keeps_only_its_row_however_the_cli_wrapped_it() {
    let saved = json!(format!("<persisted-output>\nPreview:\n{LOOK}"));
    for content in [image(LOOK), json!(LOOK), saved] {
        let kept = screened(Some(OURS), &content, false);
        assert!(kept.contains(r#""content":"Looked at Notes""#), "{kept}");
        for private in ["hunter2", "PIXELS", "toolUseResult"] {
            assert!(!kept.contains(private), "{kept}");
        }
    }
    let kept = screened(Some(OURS), &image("something else"), false);
    assert!(kept.contains(r#""content":"Used the computer""#), "{kept}");
    let refusal = "The user doesn't want to proceed with this tool use.";
    assert!(screened(Some(OURS), &json!(refusal), true).contains(refusal));
}

#[test]
fn another_tools_result_with_the_same_words_stays_whole() {
    for name in ["Bash", "mcp__other__computer_observe"] {
        let content = image(LOOK);
        let kept = screened(Some(name), &content, false);
        assert_eq!(kept, result(&content, false).to_string());
    }
}

#[test]
fn a_result_whose_call_was_not_read_is_hidden_by_its_mark() {
    assert!(!screened(None, &image(LOOK), false).contains("hunter2"));
    assert!(screened(None, &json!("hunter2"), false).contains("hunter2"));
}

/// The live stream, a reopened session, a child's steps and an expanded card.
#[tokio::test]
async fn every_reader_takes_the_screen_out_and_nothing_else() {
    for (name, hidden) in [(OURS, true), ("Read", false)] {
        let records = [call(name), result(&image(LOOK), false)];
        let text: String = records.iter().map(|record| format!("{record}\n")).collect();

        let sink = crate::events::tests::run(records.clone());
        let live = json!(sink.all("on_tool_result")).to_string();

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("s.jsonl");
        std::fs::write(&path, &text).unwrap();
        let (folder, file) = (dir.path().to_str().unwrap(), path.to_str().unwrap());
        let reopened = crate::history::load_history_in_dir("s", folder).await;
        let child = crate::history::load_workflow_agent(path.clone()).await;
        let expanded = read_tool_result_from_jsonl(file, "toolu_1").await;
        for (reader, kept) in [
            ("live", live),
            ("reopened", json!(reopened.unwrap()).to_string()),
            ("child", json!(*child.unwrap()).to_string()),
            ("expanded", expanded.unwrap()),
        ] {
            assert!(kept.contains("Looked at Notes"), "{reader}: {kept}");
            assert_eq!(kept.contains("hunter2"), !hidden, "{reader}: {kept}");
            if reader != "expanded" {
                assert_eq!(kept.contains("PIXELS"), !hidden, "{reader}: {kept}");
            }
        }
    }
}
