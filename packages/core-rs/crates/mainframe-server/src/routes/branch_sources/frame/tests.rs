use super::*;
use mainframe_types::transcript_presentation::PRESENTATION_CONTEXT_KEY;
use serde_json::{Value, json};
use std::collections::HashMap;

fn message(id: &str, role: &str, content: Value) -> ChatMessage {
    serde_json::from_value(
        json!({"id":id,"chatId":"chat","type":role,"content":content,"timestamp":"now"}),
    )
    .unwrap()
}

fn question(id: &str, text: &str) -> ChatMessage {
    message(id, "user", json!([{"type":"text","text":text}]))
}

fn frame(messages: &[ChatMessage], running: bool) -> Frame {
    Frame {
        title: "Launch".into(),
        rows: project_rows(messages, running).rows,
        revision: "sample".into(),
        listed: None,
    }
}

#[test]
fn the_review_survives_provider_id_changes_but_never_publishes_rewritten_history() {
    let initial = frame(&[question("live", "Hello")], false);
    let saved = Source {
        source_id: "branch_sample".into(),
        ticket: String::new(),
        count: 1,
        prefix: initial.anchor(1).unwrap(),
        chat_id: "chat".into(),
        title: "Launch".into(),
        endpoint: String::new(),
    };
    let next = message(
        "second",
        "assistant",
        json!([{"type":"text","text":"Welcome"}]),
    );
    let reopened = frame(&[question("replay", "Hello"), next], false);
    assert!(reopened.reviewed(&saved));
    let replaced = frame(&[question("live", "Different conversation")], false);
    assert!(!replaced.reviewed(&saved));
    assert!(!frame(&[], false).reviewed(&saved));
}

#[test]
fn a_view_excludes_hidden_turns_arguments_and_nested_work_and_forks_only_complete_turns() {
    let mut queued = question("waiting", "unsent");
    queued.metadata = Some(HashMap::from([("queued".into(), json!(true))]));
    let messages = [
        message("sys", "system", json!([{"type":"text","text":"rules"}])),
        question("first", "Read the note"),
        message(
            "tool",
            "assistant",
            json!([
                {"type":"tool_use","id":"t","name":"Read","input":{"path":"private"}},
                {"type":"text","text":"nested","parentToolUseId":"task"},
                {"type":"thinking","thinking":"internal"}
            ]),
        ),
        message(
            "out",
            "tool_result",
            json!([{"type":"tool_result","toolUseId":"t","content":"Friday","isError":false}]),
        ),
        message(
            "answer",
            "assistant",
            json!([{"type":"text","text":"See you Friday"}]),
        ),
        question("more", "And then?"),
        message(
            "partial",
            "assistant",
            json!([{"type":"text","text":"Saturday"}]),
        ),
        queued,
    ];
    let f = frame(&messages, true);
    let data: Value = serde_json::from_slice(&f.bytes().unwrap()).unwrap();
    assert_eq!(
        data["rows"],
        json!([
            {"id":"0","role":"user","text":"Read the note","complete":true},
            {"id":"1","role":"tool","text":"Read\nFriday","complete":true,"failed":false},
            {"id":"2","role":"assistant","text":"See you Friday","complete":true},
            {"id":"3","role":"user","text":"And then?","complete":false},
            {"id":"4","role":"assistant","text":"Saturday","complete":false}
        ])
    );
}

#[test]
fn a_shared_step_says_whether_it_failed_as_the_transcript_does() {
    let shared = |result: Option<Value>, state: &str| {
        let mut step = message(
            "step",
            "assistant",
            json!([{"type":"tool_use","id":"t","name":"Bash","input":{}}]),
        );
        step.metadata = reply("r", "", Some(state), false).metadata;
        let mut messages = vec![question("ask", "Run the tests"), step];
        messages.extend(result.map(|result| message("out", "tool_result", json!([result]))));
        let bytes = frame(&messages, false).bytes().unwrap();
        serde_json::from_slice::<Value>(&bytes).unwrap()["rows"].clone()
    };
    let result = |is_error: bool, interrupted: bool| {
        Some(json!({"type":"tool_result","toolUseId":"t","content":"out",
            "isError":is_error,"interrupted":interrupted}))
    };
    for (case, rows, failed) in [
        ("error", shared(result(true, false), "completed"), true),
        ("success", shared(result(false, false), "completed"), false),
        ("no result", shared(None, "completed"), false),
        ("stopped", shared(result(true, true), "cancelled"), false),
        (
            "failed before a stop",
            shared(result(true, false), "cancelled"),
            true,
        ),
    ] {
        assert_eq!(rows[1]["failed"], json!(failed), "{case}: {rows}");
        assert!(rows[0].get("failed").is_none(), "{case}: {rows}");
    }
}

#[test]
fn sharing_during_streaming_tracks_the_question_when_its_answer_grows() {
    let history = |reply, running| {
        frame(
            &[
                question("one", "What changed?"),
                message("two", "assistant", json!([{"type":"text","text":reply}])),
            ],
            running,
        )
    };
    let initial = history("Only the", true);
    let source = Source {
        source_id: "branch_sample".into(),
        ticket: String::new(),
        count: initial.count(),
        prefix: initial.anchor(initial.count()).unwrap(),
        chat_id: "chat".into(),
        title: "Launch".into(),
        endpoint: String::new(),
    };
    assert!(history("Only the headline.", false).reviewed(&source));
    assert!(!frame(&[question("one", "Different")], true).reviewed(&source));
}

fn reply(id: &str, text: &str, state: Option<&str>, nested: bool) -> ChatMessage {
    let mut m = message(id, "assistant", json!([{"type":"text","text":text}]));
    if let Some(state) = state {
        let mut context = json!({"version":1,"provider":"claude","turnId":"t","state":state,"finalEligible":false});
        if nested {
            context["parentToolUseId"] = json!("task");
        }
        m.metadata = Some(HashMap::from([(PRESENTATION_CONTEXT_KEY.into(), context)]));
    }
    m
}

fn failure() -> ChatMessage {
    message(
        "error",
        "error",
        json!([{"type":"error","message":"Session ended unexpectedly"}]),
    )
}

#[test]
fn a_stopped_or_failed_last_reply_is_never_offered_to_a_fork_as_complete() {
    let asked = || question("ask", "Summarize");
    let cases = [
        (
            "stopped",
            vec![asked(), reply("r", "Half", Some("cancelled"), false)],
            false,
        ),
        (
            "failed",
            vec![asked(), reply("r", "Half", Some("failed"), false)],
            false,
        ),
        (
            "errored",
            vec![asked(), reply("r", "Half", None, false), failure()],
            false,
        ),
        (
            "stopped helper",
            vec![asked(), reply("r", "Done", Some("cancelled"), true)],
            true,
        ),
        (
            "finished",
            vec![asked(), reply("r", "Done", Some("completed"), false)],
            true,
        ),
        (
            "answered after a stop",
            vec![
                asked(),
                reply("r", "Half", Some("cancelled"), false),
                question("again", "Go on"),
                reply("s", "Done", None, false),
            ],
            true,
        ),
    ];
    for (case, messages, complete) in cases {
        let rows = project_rows(&messages, false).rows;
        let last = rows.last().unwrap();
        assert_eq!(last.complete, complete, "{case}");
    }
}

#[test]
fn a_prompt_with_only_an_attachment_starts_a_turn_like_any_other() {
    let image = json!([{"type":"image","mediaType":"image/png","data":"AA=="}]);
    let mut file = message("file", "user", json!([]));
    file.metadata = Some(HashMap::from([(
        "attachments".into(),
        json!([{"name":"plan.pdf","kind":"file"}]),
    )]));
    let tag = r#"<attached_file_path name="plan.pdf" path="/data/plan.pdf" />"#;
    for (case, prompt) in [
        ("image", message("image", "user", image)),
        ("file", file),
        ("reloaded file", question("reloaded", tag)),
    ] {
        let messages = [
            prompt.clone(),
            reply("half", "Half", Some("cancelled"), false),
            prompt,
            reply("done", "Done", None, false),
        ];
        let projection = project_rows(&messages, false);
        assert!(!projection.stopped, "{case}");
        let rows: Vec<_> = projection
            .rows
            .iter()
            .map(|row| (row.role, row.text.as_str()))
            .collect();
        let asked = (ForkRole::User, "[Attachment unavailable]");
        assert_eq!(
            rows,
            [
                asked,
                (ForkRole::Assistant, "Half"),
                asked,
                (ForkRole::Assistant, "Done"),
            ],
            "{case}"
        );
    }
}
