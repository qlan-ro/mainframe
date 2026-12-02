//! The reply parser and the saved-answer decoder, against known questions.

use super::{KnownQuestion, KnownQuestionOption, parse, structured_answers};

fn labels(answer: &[mainframe_types::shared_str::SharedStr]) -> Vec<&str> {
    answer.iter().map(|label| label.as_str()).collect()
}

fn questions() -> Vec<KnownQuestion> {
    let option = |label: &str| KnownQuestionOption {
        label: label.into(),
    };
    vec![
        KnownQuestion {
            id: None,
            question: "Format?".into(),
            multi_select: None,
            options: Some(vec![option("MP4"), option("GIF")]),
        },
        KnownQuestion {
            id: None,
            question: "Tags?".into(),
            multi_select: Some(true),
            options: Some(vec![option("a"), option("b")]),
        },
    ]
}

#[test]
fn reads_the_notes_the_cli_writes_after_each_answer() {
    let body = r#""Format?"="GIF" notes: loop it, "Tags?"="b, a" notes: both, please. Read the answers carefully — they may request clarification."#;
    let answers = parse(body, &questions()).unwrap();
    assert_eq!(labels(&answers[0].answer), ["GIF"]);
    assert_eq!(answers[0].notes.as_deref(), Some("loop it"));
    assert_eq!(labels(&answers[1].answer), ["b", "a"]);
    assert_eq!(answers[1].notes.as_deref(), Some("both, please"));
}

#[test]
fn answers_without_notes_parse_as_before() {
    let body = r#""Format?"="MP4", "Tags?"="a". Read the answers carefully."#;
    let answers = parse(body, &questions()).unwrap();
    assert_eq!(labels(&answers[0].answer), ["MP4"]);
    assert_eq!(labels(&answers[1].answer), ["a"]);
    assert!(answers.iter().all(|answer| answer.notes.is_none()));
}

#[test]
fn saved_answers_keep_their_note() {
    let saved = serde_json::json!({
        "Format?": {"options": ["GIF"], "notes": "loop it"},
        "Tags?": {"options": ["b"], "other": "a, matte"},
    });
    let answers = structured_answers(saved.as_object().unwrap(), &questions());
    assert_eq!(answers[0].notes.as_deref(), Some("loop it"));
    assert_eq!(answers[1].notes, None);
    assert_eq!(answers[1].other.as_deref(), Some("a, matte"));
}
#[test]
fn answers_kept_by_codex_id_stay_with_their_own_twin() {
    let twin = |id: &str| KnownQuestion {
        id: Some(id.into()),
        question: "Which environment?".into(),
        multi_select: None,
        options: None,
    };
    let questions = [twin("deploy_env"), twin("test_env")];
    let kept = serde_json::json!({ "test_env": { "options": ["Prod"] } });
    let answers = structured_answers(kept.as_object().unwrap(), &questions);
    assert_eq!(answers.len(), 1);
    assert_eq!(answers[0].question_id.as_deref(), Some("test_env"));
    assert_eq!(labels(&answers[0].answer), ["Prod"]);
}

#[test]
fn undecoded_question_result_keeps_original_content() {
    let block = serde_json::from_value(serde_json::json!({
        "type": "tool_result",
        "toolUseId": "toolu_ask",
        "content": r#"{"answers":{"Which DB?":"SQLite"}}"#,
        "isError": false,
    }))
    .unwrap();

    let result = crate::display_helpers::to_tool_call_result_with_decoders(
        &block,
        Some("AskUserQuestion"),
        None,
        &crate::decoders::NoopDecoders,
    )
    .unwrap();

    assert_eq!(result.content, r#"{"answers":{"Which DB?":"SQLite"}}"#);
    assert!(result.ask_user_question.is_none());
}
