use super::*;

fn row(role: ForkRole, text: &str, complete: bool) -> ForkRow {
    ForkRow {
        role,
        text: text.into(),
        complete,
        timestamp: None,
    }
}

fn kept(rows: &[ForkRow]) -> Vec<(ForkRole, String)> {
    completed_turns(rows)
        .into_iter()
        .map(|r| (r.role, r.text))
        .collect()
}

/// Name, snapshot rows, and the rows a fork keeps.
type Case = (&'static str, Vec<ForkRow>, Vec<(ForkRole, &'static str)>);

#[test]
fn only_completed_turns_survive() {
    use ForkRole::{Assistant, Tool, User};
    let cases: &[Case] = &[
        (
            "a streaming reply and everything after it stay out",
            vec![
                row(User, "plan", true),
                row(Assistant, "done", true),
                row(User, "next", true),
                row(Tool, "ran tests", true),
                row(Assistant, "half", false),
                row(User, "later", true),
            ],
            vec![(User, "plan"), (Assistant, "done")],
        ),
        (
            "a trailing question with no reply stays out",
            vec![
                row(User, "plan", true),
                row(Tool, "read file", true),
                row(Assistant, "done", true),
                row(User, "unanswered", true),
            ],
            vec![(User, "plan"), (Tool, "read file"), (Assistant, "done")],
        ),
        (
            "blank rows are skipped",
            vec![
                row(User, "plan", true),
                row(Assistant, "  ", true),
                row(Assistant, "done", true),
            ],
            vec![(User, "plan"), (Assistant, "done")],
        ),
        (
            "nothing completed",
            vec![row(User, "plan", true), row(Assistant, "", false)],
            vec![],
        ),
    ];
    for (name, rows, expected) in cases {
        let expected: Vec<_> = expected.iter().map(|(r, t)| (*r, t.to_string())).collect();
        assert_eq!(kept(rows), expected, "{name}");
    }
}

#[test]
fn a_row_keeps_only_a_time_a_client_can_show() {
    let at = |text: &str| {
        let row = ForkRow {
            timestamp: Some(text.into()),
            ..row(ForkRole::Assistant, "done", true)
        };
        completed_turns(&[row]).remove(0).timestamp
    };
    let known = Some("2026-09-25T08:00:00.000Z".to_string());
    assert_eq!(at("2026-09-25T10:00:00+02:00"), known);
    assert_eq!(at(""), None);
    assert_eq!(at("yesterday"), None);
}

#[test]
fn imported_tool_rows_become_steps_nothing_acts_on() {
    let rows = [
        ImportedRow {
            role: ForkRole::User,
            text: "plan".into(),
            timestamp: Some("then".into()),
        },
        ImportedRow {
            role: ForkRole::Tool,
            text: "Bash\ntotal 8".into(),
            timestamp: None,
        },
        ImportedRow {
            role: ForkRole::Assistant,
            text: "Done.".into(),
            timestamp: None,
        },
    ];
    let messages = imported_messages("imp_1", "chat_1", "t", &rows);
    let json = serde_json::to_value(&messages).unwrap();
    assert_eq!(
        json,
        serde_json::json!([
            {"id": "imp_1-0", "chatId": "chat_1", "type": "user", "timestamp": "then",
             "content": [{"type": "text", "text": "plan"}]},
            {"id": "imp_1-1", "chatId": "chat_1", "type": "assistant", "timestamp": "t",
             "content": [
                {"type": "tool_use", "id": "imp_1-1", "name": "imported_step", "input": {"tool": "Bash"}},
                {"type": "tool_result", "toolUseId": "imp_1-1", "content": "total 8", "isError": false},
             ]},
            {"id": "imp_1-2", "chatId": "chat_1", "type": "assistant", "timestamp": "t",
             "content": [{"type": "text", "text": "Done."}]},
        ])
    );
}

#[test]
fn requests_reject_unknown_fields_and_roles() {
    let parse = |body: &str| serde_json::from_str::<PrivateForkRequest>(body).is_ok();
    let row = r#"{"role":"user","text":"hi","complete":true}"#;
    assert!(parse(&format!(
        r#"{{"requestId":"r","title":"t","rows":[{row}]}}"#
    )));
    assert!(!parse(&format!(
        r#"{{"requestId":"r","title":"t","rows":[{row}],"systemPrompt":"x"}}"#
    )));
    assert!(!parse(
        r#"{"requestId":"r","title":"t","rows":[{"role":"system","text":"x","complete":true}]}"#
    ));
}
