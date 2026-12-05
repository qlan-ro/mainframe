use super::*;

const PREFIX: &str = "User has answered your questions: ";
const SUFFIX: &str = ". You can now continue with the user's answers in mind.";

fn ans(q: &str, a: &[&str]) -> AskUserQuestionAnswer {
    AskUserQuestionAnswer {
        question: q.to_string(),
        question_id: None,
        answer: a.iter().map(|&s| s.into()).collect(),
        choices: None,
        other: None,
        other_index: None,
        preview: None,
        notes: None,
    }
}

fn kq(question: &str, multi_select: Option<bool>) -> KnownQuestion {
    KnownQuestion {
        id: None,
        question: question.to_string(),
        multi_select,
        options: None,
    }
}

#[test]
fn parses_a_single_question_answer() {
    let s = format!("{PREFIX}\"Which DB?\"=\"Postgres\"{SUFFIX}");
    assert_eq!(
        parse_ask_user_question_result(&s, None),
        vec![ans("Which DB?", &["Postgres"])]
    );
}

#[test]
fn parses_multiple_questions() {
    let s = format!("{PREFIX}\"Q1\"=\"A1\", \"Q2\"=\"A2\"{SUFFIX}");
    assert_eq!(
        parse_ask_user_question_result(&s, None),
        vec![ans("Q1", &["A1"]), ans("Q2", &["A2"])]
    );
}

#[test]
fn splits_a_multi_select_answer_on_commas() {
    let s = format!("{PREFIX}\"Pick\"=\"Red,Green,Blue\"{SUFFIX}");
    assert_eq!(
        parse_ask_user_question_result(&s, None),
        vec![ans("Pick", &["Red", "Green", "Blue"])]
    );
}

#[test]
fn captures_preview_and_notes_segments() {
    let s = format!(
        "{PREFIX}\"Layout?\"=\"Grid\" selected preview:\n<div>grid</div> user notes: prefer dense, \"Theme?\"=\"Dark\"{SUFFIX}"
    );
    let mut expected0 = ans("Layout?", &["Grid"]);
    expected0.preview = Some("<div>grid</div>".to_string());
    expected0.notes = Some("prefer dense".to_string());
    assert_eq!(
        parse_ask_user_question_result(&s, None),
        vec![expected0, ans("Theme?", &["Dark"])]
    );
}

#[test]
fn tolerates_commas_when_no_preview_notes_follow() {
    let s = format!("{PREFIX}\"Name\"=\"Doe, John\"{SUFFIX}");
    assert_eq!(
        parse_ask_user_question_result(&s, None),
        vec![ans("Name", &["Doe", "John"])]
    );
}

#[test]
fn captures_a_preview_that_uses_crlf_before_the_body() {
    let s = format!(
        "{PREFIX}\"Layout?\"=\"Grid\" selected preview:\r\n<div/> user notes: dense{SUFFIX}"
    );
    let mut e = ans("Layout?", &["Grid"]);
    e.preview = Some("<div/>".to_string());
    e.notes = Some("dense".to_string());
    assert_eq!(parse_ask_user_question_result(&s, None), vec![e]);
}

#[test]
fn anchored_preserves_a_question_with_double_quotes() {
    let q = "\"Prepare Release Bugs\" is ambiguous to me — what do you want done?";
    let s =
        format!("{PREFIX}\"{q}\"=\"1. cannot paste/attach images anymore in composer\"{SUFFIX}");
    assert_eq!(
        parse_ask_user_question_result(&s, Some(&[kq(q, Some(false))])),
        vec![ans(
            q,
            &["1. cannot paste/attach images anymore in composer"]
        )]
    );
}

#[test]
fn anchored_keeps_free_text_verbatim() {
    let q1 = "When you try to paste or attach an image in the composer, what exactly happens?";
    let q2 = "Which entry points are broken?";
    let a1 = "nothing happens at all, but forgot to mention that i run on that debug/queued-messages branch which also contains latest main";
    let a2 = "both, paperclip works until i choose the image i want to upload. once i hit \"open\" nothing shows up in the composer";
    let s = format!("{PREFIX}\"{q1}\"=\"{a1}\", \"{q2}\"=\"{a2}\"{SUFFIX}");
    assert_eq!(
        parse_ask_user_question_result(&s, Some(&[kq(q1, Some(false)), kq(q2, Some(false))])),
        vec![ans(q1, &[a1]), ans(q2, &[a2])]
    );
}

#[test]
fn anchored_splits_multi_select_only_for_multiselect() {
    let s = format!("{PREFIX}\"Pick\"=\"Red,Blue\"{SUFFIX}");
    let q = KnownQuestion {
        id: None,
        question: "Pick".to_string(),
        multi_select: Some(true),
        options: Some(vec![
            KnownQuestionOption {
                label: "Red".to_string(),
            },
            KnownQuestionOption {
                label: "Blue".to_string(),
            },
        ]),
    };
    assert_eq!(
        parse_ask_user_question_result(&s, Some(&[q])),
        vec![ans("Pick", &["Red", "Blue"])]
    );
}

#[test]
fn anchored_extracts_preview_and_notes() {
    let s = format!(
        "{PREFIX}\"Layout?\"=\"Grid\" selected preview:\n<div>grid</div> user notes: prefer dense, \"Theme?\"=\"Dark\"{SUFFIX}"
    );
    let mut e0 = ans("Layout?", &["Grid"]);
    e0.preview = Some("<div>grid</div>".to_string());
    e0.notes = Some("prefer dense".to_string());
    assert_eq!(
        parse_ask_user_question_result(
            &s,
            Some(&[kq("Layout?", Some(false)), kq("Theme?", Some(false))])
        ),
        vec![e0, ans("Theme?", &["Dark"])]
    );
}

#[test]
fn anchored_omits_unanswered_questions() {
    let s = format!("{PREFIX}\"Q1\"=\"A1\"{SUFFIX}");
    assert_eq!(
        parse_ask_user_question_result(&s, Some(&[kq("Q1", Some(false)), kq("Q2", Some(false))])),
        vec![ans("Q1", &["A1"])]
    );
}

#[test]
fn falls_back_to_legacy_when_no_question_matches() {
    let s = format!("{PREFIX}\"Different\"=\"X\"{SUFFIX}");
    assert_eq!(
        parse_ask_user_question_result(&s, Some(&[kq("Unrelated", Some(false))])),
        vec![ans("Different", &["X"])]
    );
}

#[test]
fn returns_empty_for_non_askuserquestion_or_malformed() {
    assert_eq!(parse_ask_user_question_result("", None), Vec::new());
    assert_eq!(
        parse_ask_user_question_result("totally unrelated tool output", None),
        Vec::new()
    );
    assert_eq!(
        parse_ask_user_question_result(&format!("{PREFIX}garbage no quotes{SUFFIX}"), None),
        Vec::new()
    );
}

#[test]
fn new_wording_single_question() {
    let new_prefix = "Your questions have been answered: ";
    let new_suffix = ". You can now continue with these answers in mind.";
    let s = format!("{new_prefix}\"What size pizza?\"=\"Small\"{new_suffix}");
    assert_eq!(
        parse_ask_user_question_result(&s, Some(&[kq("What size pizza?", None)])),
        vec![ans("What size pizza?", &["Small"])]
    );
}

#[test]
fn new_wording_multiple_questions() {
    let new_prefix = "Your questions have been answered: ";
    let new_suffix = ". You can now continue with these answers in mind.";
    let s = format!("{new_prefix}\"Q1\"=\"A1\", \"Q2\"=\"A2\"{new_suffix}");
    assert_eq!(
        parse_ask_user_question_result(&s, Some(&[kq("Q1", Some(false)), kq("Q2", Some(false))])),
        vec![ans("Q1", &["A1"]), ans("Q2", &["A2"])]
    );
}

#[test]
fn new_wording_legacy_path_strips_suffix() {
    let new_prefix = "Your questions have been answered: ";
    let new_suffix = ". You can now continue with these answers in mind.";
    let s = format!("{new_prefix}\"What size pizza?\"=\"Small\"{new_suffix}");
    assert_eq!(
        parse_ask_user_question_result(&s, None),
        vec![ans("What size pizza?", &["Small"])]
    );
}

#[test]
fn old_wording_still_parses() {
    let s = "User has answered your questions: \"What size pizza?\"=\"Small\". You can now continue with the user's answers in mind.";
    assert_eq!(
        parse_ask_user_question_result(s, Some(&[kq("What size pizza?", None)])),
        vec![ans("What size pizza?", &["Small"])]
    );
}

#[test]
fn unrecognised_prefix_returns_empty() {
    assert_eq!(
        parse_ask_user_question_result("User skipped the question", None),
        Vec::new()
    );
}

#[test]
fn canonical_cli_string_matches_shared_fixture() {
    // Mirrors ASK_USER_QUESTION_FIXTURE (types): Which DB? → Postgres; Pick →
    // [Red, Blue] with notes "dense".
    let s = "User has answered your questions: \"Which DB?\"=\"Postgres\", \"Pick\"=\"Red,Blue\" user notes: dense. You can now continue with the user's answers in mind.";
    let mut second = ans("Pick", &["Red", "Blue"]);
    second.notes = Some("dense".to_string());
    assert_eq!(
        parse_ask_user_question_result(s, None),
        vec![ans("Which DB?", &["Postgres"]), second]
    );
}

#[test]
fn decodes_current_claude_answers() {
    let content = "The user answered: \"Choose a color\"=\"Blue, with a \"matte\" finish\". Read the answers carefully before continuing.";
    assert_eq!(
        parse_ask_user_question_result(content, Some(&[kq("Choose a color", Some(false))])),
        vec![ans("Choose a color", &["Blue, with a \"matte\" finish"])]
    );
}

#[test]
fn shared_reply_vectors() {
    let cases: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("question_reply_vectors.json")).unwrap();
    for case in cases {
        let args =
            serde_json::from_value(serde_json::json!({"questions": case["questions"]})).unwrap();
        let questions = crate::display_helpers::extract_known_questions(Some(&args)).unwrap();
        let expected: Vec<AskUserQuestionAnswer> =
            serde_json::from_value(case["expected"].clone()).unwrap();
        assert_eq!(
            parse_ask_user_question_result(case["reply"].as_str().unwrap(), Some(&questions)),
            expected,
            "{}",
            case["name"],
        );
    }
}

#[test]
fn native_result_answers_take_precedence_over_input_and_text() {
    use crate::decoders::{MainframeDecoders, ToolResultDecoders};
    let input = serde_json::from_value(serde_json::json!({
        "questions": [{"question": "Color?", "multiSelect": true}],
        "answers": {"Color?": ["Red"]}
    }))
    .unwrap();
    let text = r#"The user answered: "Color?"="Blue"."#;
    assert_eq!(
        MainframeDecoders.ask_user_question(text, Some(&input), None),
        Some(vec![ans("Color?", &["Red"])])
    );
    let result = r#"{"answers":{"Color?":["Blue, with a matte finish"]}}"#;
    assert_eq!(
        MainframeDecoders.ask_user_question(
            result,
            Some(&input),
            serde_json::from_str(result).ok().as_ref()
        ),
        Some(vec![ans("Color?", &["Blue, with a matte finish"])])
    );
}
