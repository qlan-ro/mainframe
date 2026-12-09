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
fn parses_cli_reply_strings() {
    let quoted = "\"Prepare Release Bugs\" is ambiguous to me — what do you want done?";
    let (q1, q2) = (
        "When you paste an image, what happens?",
        "Which entry points are broken?",
    );
    let a1 = "nothing happens at all, but i run on that debug/queued-messages branch";
    let a2 = "both, paperclip works until i hit \"open\", then nothing shows up";
    let mut layout = ans("Layout?", &["Grid"]);
    layout.preview = Some("<div>grid</div>".to_string());
    layout.notes = Some("prefer dense".to_string());
    // Mirrors ASK_USER_QUESTION_FIXTURE (types).
    let mut pick = ans("Pick", &["Red", "Blue"]);
    pick.notes = Some("dense".to_string());
    let mut crlf = ans("Layout?", &["Grid"]);
    crlf.preview = Some("<div/>".to_string());
    crlf.notes = Some("dense".to_string());
    let preview_reply = format!(
        "{PREFIX}\"Layout?\"=\"Grid\" selected preview:\n<div>grid</div> user notes: prefer dense, \"Theme?\"=\"Dark\"{SUFFIX}"
    );
    let cases = [
        (
            "the shared fixture: several questions, comma multi-select, notes",
            format!(
                "{PREFIX}\"Which DB?\"=\"Postgres\", \"Pick\"=\"Red,Blue\" user notes: dense{SUFFIX}"
            ),
            None,
            vec![ans("Which DB?", &["Postgres"]), pick],
        ),
        (
            "preview and notes segments",
            preview_reply.clone(),
            None,
            vec![layout.clone(), ans("Theme?", &["Dark"])],
        ),
        (
            "anchored preview and notes segments",
            preview_reply,
            Some(vec![kq("Layout?", Some(false)), kq("Theme?", Some(false))]),
            vec![layout, ans("Theme?", &["Dark"])],
        ),
        (
            "a preview with CRLF before its body",
            format!(
                "{PREFIX}\"Layout?\"=\"Grid\" selected preview:\r\n<div/> user notes: dense{SUFFIX}"
            ),
            None,
            vec![crlf],
        ),
        (
            "legacy split trims around commas",
            format!("{PREFIX}\"Name\"=\"Doe, John\"{SUFFIX}"),
            None,
            vec![ans("Name", &["Doe", "John"])],
        ),
        (
            "no known question matches, so the legacy parse is used",
            format!("{PREFIX}\"Different\"=\"X\"{SUFFIX}"),
            Some(vec![kq("Unrelated", Some(false))]),
            vec![ans("Different", &["X"])],
        ),
        (
            "an anchored question containing double quotes",
            format!("{PREFIX}\"{quoted}\"=\"1. cannot paste images\"{SUFFIX}"),
            Some(vec![kq(quoted, Some(false))]),
            vec![ans(quoted, &["1. cannot paste images"])],
        ),
        (
            "anchored free text with commas and quotes stays verbatim",
            format!("{PREFIX}\"{q1}\"=\"{a1}\", \"{q2}\"=\"{a2}\"{SUFFIX}"),
            Some(vec![kq(q1, Some(false)), kq(q2, Some(false))]),
            vec![ans(q1, &[a1]), ans(q2, &[a2])],
        ),
    ];
    for (name, reply, known, expected) in cases {
        assert_eq!(
            parse_ask_user_question_result(&reply, known.as_deref()),
            expected,
            "{name}"
        );
    }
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
