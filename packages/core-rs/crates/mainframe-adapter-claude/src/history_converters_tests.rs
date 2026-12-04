use super::*;
use serde_json::json;

fn attachment_entry(over: Value, attachment_over: Value) -> Value {
    let mut attachment = json!({
        "type": "queued_command",
        "prompt": [{ "type": "text", "text": "original queued text" }],
        "source_uuid": "u-src",
        "commandMode": "prompt",
        "timestamp": "2026-07-04T00:00:00Z"
    });
    if let Some(o) = attachment_over.as_object() {
        for (k, v) in o {
            attachment[k] = v.clone();
        }
    }
    let mut entry = json!({
        "type": "attachment",
        "uuid": "e1",
        "timestamp": "2026-07-04T00:00:01Z",
        "attachment": attachment
    });
    if let Some(o) = over.as_object() {
        for (k, v) in o {
            entry[k] = v.clone();
        }
    }
    entry
}

#[test]
fn converts_prompt_mode_queued_command_with_original_text() {
    let msg = convert_history_entry(
        &attachment_entry(json!({}), json!({})),
        "c1",
        &mut std::collections::HashSet::new(),
    )
    .unwrap();
    assert_eq!(msg.r#type, ChatMessageType::User);
    assert_eq!(
        msg.content,
        vec![text_block("original queued text".to_string())]
    );
    assert_eq!(msg.id, "e1");
    assert_eq!(msg.timestamp, "2026-07-04T00:00:01Z");
    assert_eq!(msg.metadata.unwrap().get("steered"), Some(&json!(true)));
}

#[test]
fn skips_signature_only_empty_thinking_blocks_in_assistant_history() {
    let entry = json!({
        "type": "assistant",
        "uuid": "a1",
        "timestamp": "2026-07-04T00:00:01Z",
        "message": { "content": [
            { "type": "thinking", "thinking": "   ", "signature": "sig" },
            { "type": "thinking", "thinking": "real plan" },
            { "type": "text", "text": "hi" },
        ]}
    });
    let msg = convert_history_entry(&entry, "c1", &mut std::collections::HashSet::new()).unwrap();
    let thinkings: Vec<&str> = msg
        .content
        .iter()
        .filter_map(|b| match b {
            MessageContent::Leaf(LeafContent::Thinking { thinking, .. }) => Some(thinking.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(thinkings, vec!["real plan"]);
}

#[test]
fn handles_a_plain_string_prompt() {
    let msg = convert_history_entry(
        &attachment_entry(json!({}), json!({ "prompt": "string prompt" })),
        "c1",
        &mut std::collections::HashSet::new(),
    )
    .unwrap();
    assert_eq!(msg.content, vec![text_block("string prompt".to_string())]);
}

#[test]
fn returns_null_for_task_notification_command_mode() {
    assert!(
        convert_history_entry(
            &attachment_entry(json!({}), json!({ "commandMode": "task-notification" })),
            "c1",
            &mut std::collections::HashSet::new()
        )
        .is_none()
    );
}

#[test]
fn returns_null_for_non_queued_command_attachments() {
    assert!(
        convert_history_entry(
            &attachment_entry(json!({}), json!({ "type": "edited_text_file" })),
            "c1",
            &mut std::collections::HashSet::new()
        )
        .is_none()
    );
}

#[test]
fn converts_the_real_captured_fixture_entry() {
    let raw = include_str!("__fixtures__/queued-command-attachment.jsonl");
    let entry = raw
        .lines()
        .filter(|l| !l.is_empty())
        .map(|l| serde_json::from_str::<Value>(l).unwrap())
        .find(|e| {
            e.get("type").and_then(Value::as_str) == Some("attachment")
                && e.get("attachment")
                    .and_then(|a| a.get("type"))
                    .and_then(Value::as_str)
                    == Some("queued_command")
        })
        .expect("fixture must contain a queued_command attachment entry");
    let msg = convert_history_entry(&entry, "c1", &mut std::collections::HashSet::new()).unwrap();
    assert_eq!(msg.r#type, ChatMessageType::User);
    let text: String = msg
        .content
        .iter()
        .map(|b| match b {
            MessageContent::Leaf(LeafContent::Text { text, .. }) => text.as_str(),
            _ => "",
        })
        .collect();
    assert!(!text.is_empty());
    assert!(!text.contains("queued_command"));
}

fn assert_command_error(entry: Value, command: &str, explanation: &str) {
    let messages = synthesize_command_error(&entry, "c1").unwrap();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0].r#type, ChatMessageType::User);
    assert_eq!(messages[0].content, vec![text_block(command.to_owned())]);
    assert_eq!(messages[1].r#type, ChatMessageType::System);
    assert_eq!(
        messages[1].content,
        vec![text_block(explanation.to_owned())]
    );
}

#[test]
fn synthesizes_unknown_command_error() {
    let explanation = "Unknown command: /typo";
    assert_command_error(
        json!({"type":"user","uuid":"u1","message":{"role":"user","content":explanation}}),
        "/typo",
        explanation,
    );
}

#[test]
fn synthesizes_policy_disabled_command_error() {
    let explanation = "/usage isn't available in this session.";
    assert_command_error(
        json!({"type":"user","uuid":"u1","message":{"role":"user","content":explanation}}),
        "/usage",
        explanation,
    );
}

#[test]
fn synthesizes_setup_disabled_command_error() {
    for explanation in [
        "/artifacts needs a Claude subscription. This session uses ANTHROPIC_API_KEY instead.",
        "/artifacts isn't available while DISABLE_TELEMETRY is set.",
        "/artifacts isn't available with Bedrock. See https://code.claude.com/docs/en/feature-availability",
    ] {
        assert_command_error(
            json!({"type":"system","subtype":"informational","level":"warning","isMeta":false,
                   "uuid":"u1","content":explanation}),
            "/artifacts",
            explanation,
        );
    }
    let prompt = json!({"type":"user","message":{"role":"user",
                       "content":"/artifacts isn't available while DISABLE_TELEMETRY is set."}});
    assert!(synthesize_command_error(&prompt, "c1").is_none());
}

/// History replays an `html_render` call (todo #437) without its document,
/// as the live stream does.
#[test]
fn drops_the_document_from_an_html_render_call_in_history() {
    let entry = json!({
        "type": "assistant",
        "uuid": "a1",
        "timestamp": "2026-12-01T00:00:01Z",
        "message": { "content": [{
            "type": "tool_use", "id": "toolu_1", "name": "mcp__mainframe__html_render",
            "input": { "html": "<p>x</p>", "title": "Chart" }
        }]}
    });
    let msg = convert_history_entry(&entry, "c1", &mut std::collections::HashSet::new()).unwrap();
    assert_eq!(
        serde_json::to_value(&msg.content[0]).unwrap()["input"],
        json!({ "title": "Chart", "htmlBytes": 8 })
    );
}

#[test]
fn compact_stdout_echo_is_hidden_in_history() {
    let stdout = "<local-command-stdout>Compacted </local-command-stdout>";
    let prompt = format!("Explain {stdout} in the transcript.");
    let mut seen = std::collections::HashSet::new();
    for content in [json!(stdout), json!([{"type": "text", "text": stdout}])] {
        let entry = json!({"type": "user", "message": {"role": "user", "content": content}});
        assert!(convert_history_entry(&entry, "test-chat", &mut seen).is_none());
    }
    let entry = json!({
        "type": "user", "message": {"role": "user", "content": [{"type": "text", "text": prompt}]}
    });
    let message = convert_history_entry(&entry, "test-chat", &mut seen).unwrap();
    assert_eq!(message.content, vec![text_block(prompt)]);
}

#[test]
fn keeps_wrapper_only_string_prompt_in_history() {
    assert_wrapper_only_prompt_survives_history(false);
}

#[test]
fn keeps_wrapper_only_text_block_prompt_in_history() {
    assert_wrapper_only_prompt_survives_history(true);
}

fn assert_wrapper_only_prompt_survives_history(text_block_content: bool) {
    let stdout = "<local-command-stdout>Example</local-command-stdout>";
    let content = if text_block_content {
        json!([{"type": "text", "text": stdout}])
    } else {
        json!(stdout)
    };
    for (field, value) in [
        ("promptSource", json!("sdk")),
        ("origin", json!({"kind": "human"})),
    ] {
        let mut entry = json!({"type": "user", "message": {"role": "user", "content": content}});
        entry[field] = value;
        let message = convert_history_entry(&entry, "test-chat", &mut Default::default()).unwrap();
        assert_eq!(message.content, vec![text_block(stdout.to_string())]);
    }
}
