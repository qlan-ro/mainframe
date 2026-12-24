use super::super::rows::project_rows;
use super::*;
use mainframe_types::chat::ChatMessage;
use serde_json::{Value, json};
use std::collections::HashMap;

fn message(role: &str, content: Value) -> ChatMessage {
    serde_json::from_value(json!({"id":nanoid::nanoid!(),"chatId":"c","type":role,
        "content":content,"timestamp":"now"}))
    .unwrap()
}

fn said(role: &str, text: &str) -> ChatMessage {
    message(role, json!([{"type":"text","text":text}]))
}

fn you(text: &str) -> ChatMessage {
    said("user", text)
}

fn agent(text: &str) -> ChatMessage {
    said("assistant", text)
}

fn stopped(text: &str) -> ChatMessage {
    let context = json!({"version":1,"provider":"claude","turnId":"t","state":"cancelled","finalEligible":false});
    let mut message = agent(text);
    let key = mainframe_types::transcript_presentation::PRESENTATION_CONTEXT_KEY;
    message.metadata = Some(HashMap::from([(key.to_owned(), context)]));
    message
}

fn tool() -> [ChatMessage; 2] {
    [
        message(
            "assistant",
            json!([{"type":"tool_use","id":"t","name":"Bash","input":{}}]),
        ),
        message(
            "tool_result",
            json!([{"type":"tool_result","toolUseId":"t","content":"ok","isError":false}]),
        ),
    ]
}

fn holds(reviewed: &[ChatMessage], now: &[ChatMessage]) -> bool {
    let stored = Reviewed::of(&project_rows(reviewed, false).rows);
    let stored = serde_json::to_string(&stored).unwrap();
    let stored: Reviewed = serde_json::from_str(&stored).unwrap();
    stored.holds(&project_rows(now, false).rows)
}

/// `lines` of a Claude transcript as a restarted worker reads them.
async fn claude(lines: Vec<Value>) -> Vec<ChatMessage> {
    let dir = tempfile::tempdir().unwrap();
    let lines = lines.into_iter().enumerate().map(|(index, mut line)| {
        line["uuid"] = json!(format!("u{index}"));
        line["sessionId"] = json!("s");
        line["timestamp"] = json!("2026-12-23T00:00:00Z");
        line.to_string()
    });
    let body = lines.collect::<Vec<_>>().join("\n");
    std::fs::write(dir.path().join("s.jsonl"), body).unwrap();
    let dir = dir.path().to_string_lossy();
    mainframe_adapter_claude::history::load_history_in_dir("s", &dir)
        .await
        .unwrap()
}

fn typed(text: &str) -> Value {
    json!({"type":"user","message":{"role":"user","content":[{"type":"text","text":text}]}})
}

fn replied(id: &str, text: &str) -> Value {
    json!({"type":"assistant","message":{"id":id,"role":"assistant","stop_reason":"end_turn",
        "content":[{"type":"text","text":text}]}})
}

/// `items` of a Codex thread as a restarted worker reads them.
fn codex(items: Value) -> Vec<ChatMessage> {
    let items: Vec<mainframe_adapter_codex::item_types::ThreadItem> =
        serde_json::from_value(items).unwrap();
    let none = HashMap::new();
    mainframe_adapter_codex::history::convert_thread_items(&items, "s", &none, &HashMap::new())
}

#[tokio::test]
async fn a_claude_chat_keeps_its_share_after_a_restart() {
    let live = [
        you("Read this"),
        agent("Read it"),
        you("/launch-config"),
        agent("Written"),
        you("/review the API"),
        stopped("Half a sen"),
        you("Go on"),
        agent("Do"),
        you("In blue"),
        agent("ne\n"),
    ];
    let file = r#"<attached_file_path name="a.md" path="/data/a.md" />"#;
    let reloaded = claude(vec![
        typed(&format!("{file}\n\nRead this")),
        replied("a", "Read it"),
        typed("<mainframe-command name=\"launch-config\" id=\"cmd_1\">\nWrite\n</mainframe-command>"),
        replied("b", "Written"),
        json!({"type":"user","message":{"role":"user","content":
            "<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>the API</command-args>"}}),
        typed("[Request interrupted by user]"),
        typed("Go on"),
        replied("c", "Do"),
        replied("d", "ne"),
        json!({"type":"attachment","attachment":{"type":"queued_command","commandMode":"prompt",
            "prompt":"In blue"}}),
        replied("e", "And more, said after the review"),
    ])
    .await;
    assert!(holds(&live, &reloaded));
    let shown = project_rows(&reloaded, false).rows;
    assert_eq!(shown[0].text, "Read this", "no path of the owner's worker");
    assert!(!shown.iter().any(|row| row.text.contains("<mainframe")));
}

#[test]
fn a_codex_chat_keeps_its_share_after_a_restart() {
    let linked = message(
        "user",
        json!([{"type":"image","mediaType":"image/png","data":"AA=="},
            {"type":"text","text":"See "},
            {"type":"resource_link","uri":"https://example.com/a","name":"a"},
            {"type":"text","text":" and check"}]),
    );
    let [call, result] = tool();
    let live = [linked, call, result, agent("Checked")];
    let reloaded = codex(json!([
        {"id":"q","type":"userMessage","content":[{"type":"localImage","path":"/gone.png"},
            {"type":"text","text":"See [a](https://example.com/a) and check"}]},
        {"id":"a","type":"agentMessage","text":"Checked"}
    ]));
    assert!(format!("{reloaded:?}").contains("Image unavailable"));
    assert!(holds(&live, &reloaded));

    let picture = message(
        "user",
        json!([{"type":"image","mediaType":"image/png","data":"AA=="}]),
    );
    let reloaded = codex(json!([
        {"id":"q","type":"userMessage","content":[{"type":"localImage","path":"/gone.png"}]},
        {"id":"a","type":"agentMessage","text":"Checked"}
    ]));
    assert!(holds(&[picture.clone(), agent("Checked")], &reloaded));
    for unanswered in [vec![picture.clone()], vec![picture, stopped("Che")]] {
        assert!(holds(&unanswered, &reloaded), "shared before a full reply");
        assert!(!holds(&unanswered, &[you("Hello"), agent("Hi")]));
    }
}

#[test]
fn joined_split_and_unrecorded_parts_are_the_same_conversation() {
    let [call, result] = tool();
    let live = [you("Hi"), agent("One."), call, result, agent("Two.")];
    assert!(holds(&live, &[you("Hi"), agent("One.\n\nTwo.")]));
    assert!(holds(&[you("Hi"), agent("One. Two.")], &live));
    let with_command = [you("/compact"), you("Hi"), agent("One.")];
    assert!(holds(&with_command, &[you("Hi"), agent("One.")]));
    assert!(holds(&[you("Hi"), agent("One.")], &with_command));
    assert!(holds(&[you("Hi")], &live), "shared before the reply");
}

#[test]
fn a_rewind_or_another_branch_is_another_conversation() {
    let reviewed = [
        you("Plan it"),
        agent("Plan A"),
        you("Build"),
        agent("Built"),
    ];
    let cases: [(&str, Vec<ChatMessage>); 7] = [
        ("rewound one turn", vec![you("Plan it"), agent("Plan A")]),
        (
            "rewound and asked otherwise",
            vec![
                you("Plan it"),
                agent("Plan A"),
                you("Drop it"),
                agent("Built"),
            ],
        ),
        (
            "another branch from the first reply",
            vec![
                you("Plan it"),
                agent("Plan B"),
                you("Build"),
                agent("Built"),
            ],
        ),
        (
            "the last prompt answered anew",
            vec![you("Plan it"), agent("Plan A"), you("Build"), agent("Bu")],
        ),
        (
            "replies in another order",
            vec![
                you("Plan it"),
                agent("Built"),
                you("Build"),
                agent("Plan A"),
            ],
        ),
        ("another chat", vec![you("Hello"), agent("Hi")]),
        ("nothing", vec![]),
    ];
    for (case, now) in cases {
        assert!(!holds(&reviewed, &now), "{case}");
    }
    let only_command = [you("/review")];
    assert!(!holds(&only_command, &[you("Hello"), agent("Hi")]));
}
