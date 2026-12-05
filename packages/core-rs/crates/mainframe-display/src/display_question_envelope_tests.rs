use super::*;

#[test]
fn question_envelopes_are_rendered_before_truncation() {
    for size in [18 * 1024, 40 * 1024, 20] {
        let other = "x".repeat(size);
        let reply = format!("Your questions have been answered: \"Which DB?\"=\"{other}\".");
        let block = content_from(json!({
            "type": "tool_result",
            "toolUseId": "toolu_ask",
            "content": json!({
                "answers": {"Which DB?": {"options": [], "other": other, "legacy": other}},
                "originalReply": reply,
            }).to_string(),
            "isError": false,
        }));
        let input = HashMap::from([("questions".into(), json!([{"question": "Which DB?"}]))]);
        let result = to_tool_call_result_with_decoders(
            &block,
            Some("AskUserQuestion"),
            Some(&input),
            &crate::decoders::MainframeDecoders,
        )
        .unwrap();
        let preview = &result.content;
        if size == 40 * 1024 {
            let prefix = "Your questions have been answered: \"Which DB?\"=\"xxx";
            assert!(preview.starts_with(prefix));
            assert!(preview.contains("\n…[truncated · 40 KB — expand]…\n"));
            assert_eq!(result.truncated, Some(true));
            assert_eq!(result.full_bytes, Some(41010));
        } else {
            assert_eq!(preview, &reply);
            assert_eq!(result.truncated, None);
            assert_eq!(result.full_bytes, None);
        }
        let answers = result.ask_user_question.unwrap();
        assert_eq!(answers[0].answer.len(), 1);
        assert_eq!(answers[0].answer[0].as_str(), other);
        let structured_other = answers[0].other.as_ref().unwrap();
        assert_eq!(structured_other.as_str(), other);
        assert!(structured_other.ptr_eq(&answers[0].answer[0]));
    }
}

#[test]
fn question_envelope_without_original_reply_keeps_short_text_and_other_position() {
    let block = content_from(json!({
        "type": "tool_result",
        "toolUseId": "toolu_ask",
        "content": json!({
            "answers": {
                "Which DB?": {
                    "options": ["SQLite"],
                    "other": "Local, please",
                    "otherIndex": 0,
                    "legacy": ["Local, please", "SQLite"],
                },
            },
        }).to_string(),
        "isError": false,
    }));
    let input = HashMap::from([("questions".into(), json!([{"question": "Which DB?"}]))]);
    let result = to_tool_call_result_with_decoders(
        &block,
        Some("AskUserQuestion"),
        Some(&input),
        &crate::decoders::MainframeDecoders,
    )
    .unwrap();
    assert_eq!(result.content, "Which DB?: Local, please, SQLite");
    let answer = &result.ask_user_question.unwrap()[0];
    assert_eq!(answer.other_index, Some(0));
    assert_eq!(
        answer
            .answer
            .iter()
            .map(|text| text.as_str())
            .collect::<Vec<_>>(),
        ["Local, please", "SQLite"]
    );
}
