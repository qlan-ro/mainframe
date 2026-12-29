use super::*;
use serde_json::json;

fn convert(entry: &Value) -> Option<ChatMessage> {
    convert_history_entry(entry, "c1", &mut Default::default())
}

fn queued(fields: Value) -> Value {
    let mut attachment = json!({
        "type": "queued_command", "prompt": "string prompt", "source_uuid": "u-src",
        "commandMode": "prompt", "timestamp": "2026-07-04T00:00:00Z"
    });
    let fields = fields.as_object().unwrap().clone();
    attachment.as_object_mut().unwrap().extend(fields);
    json!({"type": "attachment", "uuid": "e1", "timestamp": "2026-07-04T00:00:01Z", "attachment": attachment})
}

/// Its `timestamp` is when it was read, which find would show as when it was said.
#[test]
fn only_a_record_without_a_time_says_so() {
    let ask = json!({"type": "user", "uuid": "u", "message": {"role": "user", "content": "Hi"}});
    let mut dated = ask.clone();
    dated["timestamp"] = json!("2026-07-04T00:00:00Z");
    for (entry, unknown) in [(ask, true), (dated, false)] {
        let metadata = convert(&entry).unwrap().metadata.unwrap_or_default();
        assert_eq!(metadata.contains_key("timeUnknown"), unknown, "{entry}");
    }
}

#[test]
fn a_queued_command_is_a_steered_user_message() {
    let recorded = include_str!("__fixtures__/queued-command-attachment.jsonl");
    let recorded = recorded
        .lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok());
    let mut recorded = recorded.filter(|entry| entry["attachment"]["type"] == "queued_command");
    let blocks = json!([{"type": "text", "text": "original queued text"}]);
    let cases = [
        (queued(json!({})), "string prompt"),
        (queued(json!({"prompt": blocks})), "original queued text"),
        (
            recorded.next_back().unwrap(),
            "When you get a chance, say the exact words QUEUED-B-SEEN.",
        ),
    ];
    for (entry, prompt) in cases {
        let message = convert(&entry).unwrap();
        assert_eq!(message.r#type, ChatMessageType::User, "{prompt}");
        assert_eq!(message.content, [text_block(prompt.to_string())]);
        assert_eq!(entry["uuid"], message.id, "{prompt}");
        assert_eq!(entry["timestamp"], message.timestamp, "{prompt}");
        assert_eq!(message.metadata.unwrap()["steered"], true, "{prompt}");
    }
    for other in [
        json!({"commandMode": "task-notification"}),
        json!({"type": "edited_text_file"}),
    ] {
        assert!(convert(&queued(other.clone())).is_none(), "{other}");
    }
}

#[test]
fn only_what_the_transcript_shows_is_converted() {
    let text = |text: &str| json!([{"type": "text", "text": text}]);
    let user = |content: &Value, field: &str, value: Value| json!({"type": "user", field: value, "message": {"role": "user", "content": content}});
    let compacted = "<local-command-stdout>Compacted </local-command-stdout>";
    let quoting = format!("Explain {compacted} in the transcript.");
    let quoted_skill =
        "Explain this output:\nBase directory for this skill: /tmp/example\nWhy did it fail?";
    let wrapper = "<local-command-stdout>Example</local-command-stdout>";
    let remote = "<command-name>server:lookup</command-name>\n<skill-format>true</skill-format>\nInstructions";
    let mut cases = vec![
        // An empty thinking block carries only a signature.
        (
            json!({"type": "assistant", "uuid": "a1", "message": {"content": [
                {"type": "thinking", "thinking": "   ", "signature": "sig"},
                {"type": "thinking", "thinking": "real plan"},
                {"type": "text", "text": "hi"}
            ]}}),
            Some(
                json!([{"type": "thinking", "thinking": "real plan"}, {"type": "text", "text": "hi"}]),
            ),
        ),
        // The daemon stores the page once (todo #437).
        (
            json!({"type": "assistant", "uuid": "a1", "message": {"content": [{
                "type": "tool_use", "id": "t1", "name": "mcp__mainframe__html_render",
                "input": {"html": "<p>x</p>", "title": "Chart"}
            }]}}),
            Some(
                json!([{"type": "tool_use", "id": "t1", "name": "mcp__mainframe__html_render",
                "input": {"title": "Chart", "htmlBytes": 8}}]),
            ),
        ),
    ];
    for shape in [
        |text: &str| json!(text),
        |text: &str| json!([{"type": "text", "text": text}]),
    ] {
        for prompt in [quoting.as_str(), quoted_skill] {
            cases.push((
                user(&shape(prompt), "uuid", json!("u1")),
                Some(text(prompt)),
            ));
        }
        cases.push((user(&shape(compacted), "uuid", json!("u1")), None));
        cases.push((user(&shape(remote), "uuid", json!("u1")), None));
        // A person's prompt survives even when it is nothing but a wrapper.
        for (field, value) in [
            ("promptSource", json!("sdk")),
            ("origin", json!({"kind": "human"})),
        ] {
            cases.push((user(&shape(wrapper), field, value), Some(text(wrapper))));
        }
    }
    for (entry, expected) in cases {
        let content = convert(&entry).map(|message| json!(message.content));
        assert_eq!(content, expected, "{entry}");
    }
}

#[test]
fn a_command_the_cli_refused_shows_the_command_and_the_reason() {
    let user = |text: &str| json!({"type": "user", "uuid": "u1", "message": {"role": "user", "content": text}});
    let notice = |text: &str| json!({"type": "system", "subtype": "informational", "level": "warning", "isMeta": false, "uuid": "u1", "content": text});
    let unset = "/artifacts isn't available while DISABLE_TELEMETRY is set.";
    let subscription =
        "/artifacts needs a Claude subscription. This session uses ANTHROPIC_API_KEY instead.";
    let bedrock = "/artifacts isn't available with Bedrock. See https://code.claude.com/docs/en/feature-availability";
    let disabled = "/radio comes from Extras, which is turned off. Turn it on in /plugin.";
    let managed = "/radio comes from Extras, which your organization turned off.";
    let missing = "/radio comes from Extras, which isn't running in this session.";
    let terminal = "/radio comes from Extras, which is turned off. To turn it on, run `claude plugin enable cc-plugin-promos@builtin` in a terminal, then restart Claude Code.";
    let unknown = "Unknown command: /typo";
    let policy = "/usage isn't available in this session.";
    for (entry, command, reason) in [
        (user(unknown), "/typo", unknown),
        (user(policy), "/usage", policy),
        (notice(subscription), "/artifacts", subscription),
        (notice(unset), "/artifacts", unset),
        (notice(bedrock), "/artifacts", bedrock),
        (notice(disabled), "/radio", disabled),
        (notice(managed), "/radio", managed),
        (notice(missing), "/radio", missing),
        (notice(terminal), "/radio", terminal),
    ] {
        let messages = synthesize_command_error(&entry, "c1").unwrap();
        let shown: Vec<_> = messages
            .into_iter()
            .map(|m| (m.r#type, m.content))
            .collect();
        let text = |text: &str| vec![text_block(text.to_string())];
        assert_eq!(
            shown,
            [
                (ChatMessageType::User, text(command)),
                (ChatMessageType::System, text(reason))
            ]
        );
    }
    assert!(synthesize_command_error(&user(unset), "c1").is_none());
    assert!(
        synthesize_command_error(&notice("/radio comes from Extras, which failed."), "c1")
            .is_none()
    );
}

#[test]
fn what_cut_a_stored_turn_off_loads_as_its_error() {
    let entry = |text: &str, api_error: bool| {
        json!({"type": "assistant", "uuid": "a", "timestamp": "2026-12-04T00:00:00Z",
            "isApiErrorMessage": api_error, "message": {"id": "m", "role": "assistant",
            "content": [{"type": "text", "text": text}]}})
    };
    let limit = "You've hit your limit · resets 3pm (Europe/Paris)";
    for (text, error) in [
        (limit, "Claude’s limit is reached. It resets at 3pm."),
        ("Not logged in · Please run /login", "Claude is signed out."),
    ] {
        let message = convert(&entry(text, true)).unwrap();
        assert_eq!(message.r#type, ChatMessageType::Error);
        let shown = json!(message.content).to_string();
        assert!(shown.contains(error), "{shown}");
    }
    for (text, api_error) in [(limit, false), ("API Error: 500", true)] {
        let message = convert(&entry(text, api_error)).unwrap();
        assert_eq!(message.r#type, ChatMessageType::Assistant, "{text}");
    }
}
