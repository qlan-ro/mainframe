use serde_json::json;

use super::*;

const PAGE: &str = "<!doctype html>\n<p class=\"a\">caf\u{e9} \u{1f600} \\ tab\t</p>";

/// Feeds `input` one character at a time, so every boundary is a fragment boundary.
fn read(name: &str, input: &str) -> Option<(Option<String>, String)> {
    let block = json!({ "type": "tool_use", "id": "toolu_1", "name": name, "input": {} });
    let mut reader = HtmlInput::for_block(&block)?;
    let mut started = None;
    let mut html = String::new();
    for ch in input.chars() {
        for event in reader.push(&ch.to_string()) {
            match event {
                HtmlStreamEvent::Started {
                    tool_call_id,
                    title,
                } => {
                    assert_eq!(tool_call_id, "toolu_1");
                    assert!(started.replace(title).is_none(), "started twice");
                }
                HtmlStreamEvent::Appended(text) => html.push_str(&text),
                HtmlStreamEvent::Finished => panic!("finished before the block ended"),
            }
        }
    }
    assert_eq!(reader.finish().is_some(), started.is_some());
    started.map(|title| (title, html))
}

#[test]
fn a_document_is_read_whole_from_any_fragmentation() {
    let file = Some("page.html".to_string());
    let escaped = r#"{"file_path":"/w/page.html","content":"\u003cp\u003e\ud83d\ude00\u00e9\/"}"#;
    let cases = [
        (
            "file, path first",
            "Write",
            format!(
                r#"{{"file_path":"/w/page.html","content":{}}}"#,
                json!(PAGE)
            ),
            file.clone(),
            PAGE,
        ),
        (
            "file, path last",
            "Write",
            format!(
                r#"{{"content": {}, "file_path": "/w/page.html"}}"#,
                json!(PAGE)
            ),
            file.clone(),
            PAGE,
        ),
        (
            "escapes",
            "Write",
            escaped.to_string(),
            file,
            "<p>\u{1f600}\u{e9}/",
        ),
        (
            "html_render, nested keys ignored",
            "mcp__mainframe__html_render",
            format!(
                r#"{{"x":{{"html":"no","y":["a,b"]}},"html":{}}}"#,
                json!(PAGE)
            ),
            None,
            PAGE,
        ),
    ];
    for (case, tool, input, title, html) in cases {
        assert_eq!(
            read(tool, &input),
            Some((title, html.to_string())),
            "{case}"
        );
    }
}

#[test]
fn calls_that_write_no_html_report_nothing() {
    for (tool, input) in [
        ("Write", r#"{"file_path":"/w/a.md","content":"<p>x</p>"}"#),
        ("Write", r#"{"content":"<p>x</p>","file_path":"/w/html"}"#),
        ("Edit", r#"{"file_path":"/w/a.html","content":"<p>x</p>"}"#),
        ("mcp__other__html_render", r#"{"html":"<p>x</p>"}"#),
    ] {
        assert_eq!(read(tool, input), None, "{tool} {input}");
    }
}

#[test]
fn the_reader_follows_one_call_through_its_stream_events() {
    let mut slot = None;
    let mut seen = Vec::new();
    let start = |name| {
        json!({ "type": "content_block_start",
            "content_block": { "type": "tool_use", "id": "toolu_1", "name": name } })
    };
    let delta = |text| {
        json!({ "type": "content_block_delta",
            "delta": { "type": "input_json_delta", "partial_json": text } })
    };
    for event in [
        start("Write"),
        delta(r#"{"file_path":"/w/a.html","content":"<p>"#),
        json!({ "type": "message_start", "message": { "id": "msg_2" } }),
        delta("late"),
        start("Bash"),
        delta(r#"{"content":"<p>"}"#),
        json!({ "type": "content_block_stop" }),
    ] {
        seen.extend(observe(&mut slot, &event));
    }
    let started = HtmlStreamEvent::Started {
        tool_call_id: "toolu_1".into(),
        title: Some("a.html".into()),
    };
    let appended = HtmlStreamEvent::Appended("<p>".into());
    assert_eq!(seen, [started, appended, HtmlStreamEvent::Finished]);
}
