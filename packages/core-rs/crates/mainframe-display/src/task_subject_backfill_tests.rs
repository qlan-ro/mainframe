use super::*;
use serde_json::json;

fn create(id: &str, subject: &str) -> Value {
    json!({ "id": format!("toolu_create_{id}"), "name": "TaskCreate", "input": { "subject": subject },
        "category": "progress",
        "result": { "content": format!("Task #{id} created successfully: {subject}"), "isError": false } })
}

/// A TaskCreate still streaming: no result, so no task id yet.
fn pending(subject: &str) -> Value {
    json!({ "id": format!("toolu_pending_{subject}"), "name": "TaskCreate",
        "input": { "subject": subject }, "category": "progress" })
}

fn update(task_id: Value, subject: Option<&str>) -> Value {
    let mut item = json!({ "id": format!("toolu_update_{task_id}"), "name": "TaskUpdate",
        "input": { "taskId": task_id, "status": "completed" }, "category": "progress",
        "result": { "content": format!("Updated task #{task_id} status"), "isError": false } });
    if let Some(subject) = subject {
        item["input"]["subject"] = json!(subject);
    }
    item
}

fn message(index: usize, content: Value) -> DisplayMessage {
    serde_json::from_value(json!({ "id": format!("m{index}"), "chatId": "chat-1",
        "timestamp": "2026-07-04T00:00:00Z", "type": "assistant", "content": content }))
    .unwrap()
}

fn backfill(contents: Vec<Value>) -> Value {
    let mut messages: Vec<DisplayMessage> = contents
        .into_iter()
        .enumerate()
        .map(|(index, content)| message(index, content))
        .collect();
    backfill_in_place(&mut messages, &mut SubjectScope::new());
    serde_json::to_value(messages).unwrap()
}

/// The subject of every top-level progress item, per message.
fn subjects(out: &Value) -> Vec<Vec<Option<String>>> {
    let subject = |item: &Value| item["input"]["subject"].as_str().map(str::to_owned);
    out.as_array()
        .unwrap()
        .iter()
        .map(|m| {
            m["content"][0]["items"]
                .as_array()
                .unwrap()
                .iter()
                .map(subject)
                .collect()
        })
        .collect()
}

#[test]
fn task_updates_get_the_subject_of_their_create() {
    let s = |v: &str| Some(v.to_owned());
    let max = i64::MAX.to_string();
    let cases = [
        (
            "a later update gets the create's subject",
            vec![
                vec![create("9", "T3"), create("10", "T4")],
                vec![update(json!("9"), None)],
                vec![update(json!("9"), None), update(json!("10"), None)],
            ],
            vec![
                vec![s("T3"), s("T4")],
                vec![s("T3")],
                vec![s("T3"), s("T4")],
            ],
        ),
        (
            "an update carrying a subject keeps it and renames the task",
            vec![
                vec![create("1", "Old")],
                vec![update(json!("1"), Some("New"))],
                vec![update(json!("1"), None)],
            ],
            vec![vec![s("Old")], vec![s("New")], vec![s("New")]],
        ),
        (
            "an unknown task id stays without a subject",
            vec![vec![update(json!("42"), None)]],
            vec![vec![None]],
        ),
        (
            "a pending create falls back to sequential ids",
            vec![vec![pending("Streaming")], vec![update(json!("1"), None)]],
            vec![vec![s("Streaming")], vec![s("Streaming")]],
        ),
        (
            "the sequential fallback continues after result ids",
            vec![
                vec![create("5", "Fifth"), pending("Sixth")],
                vec![update(json!("6"), None)],
            ],
            vec![vec![s("Fifth"), s("Sixth")], vec![s("Sixth")]],
        ),
        (
            "an earlier result id does not skip the next sequential id",
            vec![
                vec![create("5", "Fifth"), create("3", "Third"), pending("Sixth")],
                vec![update(json!("6"), None)],
            ],
            vec![vec![s("Fifth"), s("Third"), s("Sixth")], vec![s("Sixth")]],
        ),
        (
            "an update for a task created out of view moves the next id past it",
            vec![
                vec![create("5", "Fifth"), update(json!("6"), Some("Existing"))],
                vec![pending("New"), update(json!("6"), None)],
            ],
            vec![
                vec![s("Fifth"), s("Existing")],
                vec![s("New"), s("Existing")],
            ],
        ),
        (
            "a numeric task id resolves",
            vec![vec![create("3", "Numeric")], vec![update(json!(3), None)]],
            vec![vec![s("Numeric")], vec![s("Numeric")]],
        ),
        (
            "a task id at the integer limit does not overflow the next id",
            vec![vec![create(&max, "Last")], vec![update(json!(max), None)]],
            vec![vec![s("Last")], vec![s("Last")]],
        ),
    ];
    for (name, messages, expected) in cases {
        let contents = messages
            .into_iter()
            .map(|items| json!([{ "type": "task_progress", "items": items }]))
            .collect();
        assert_eq!(subjects(&backfill(contents)), expected, "{name}");
    }
}

#[test]
fn subagent_task_progress_has_its_own_task_id_namespace() {
    let out = backfill(vec![
        json!([{ "type": "task_progress", "items": [create("1", "Main task")] }]),
        json!([
            { "type": "task_group", "agentId": "agent-1", "taskArgs": {}, "calls": [
                { "type": "task_progress", "items": [create("1", "Subagent task"), update(json!("1"), None)] },
            ] },
            { "type": "task_progress", "items": [update(json!("1"), None)] },
        ]),
    ]);
    assert_eq!(
        out[1]["content"][0]["calls"][0]["items"][1]["input"]["subject"],
        "Subagent task"
    );
    assert_eq!(
        out[1]["content"][1]["items"][0]["input"]["subject"],
        "Main task"
    );
}

#[test]
fn a_rename_after_a_checkpoint_leaves_the_checkpoint_unchanged() {
    let progress =
        |index, item| message(index, json!([{ "type": "task_progress", "items": [item] }]));
    let mut scope = SubjectScope::new();
    backfill_in_place(&mut [progress(0, create("1", "First"))], &mut scope);
    let checkpoint = scope.clone();
    let rename = update(json!("1"), Some("Second"));
    backfill_in_place(&mut [progress(1, rename)], &mut scope);
    let mut resumed = [progress(2, update(json!("1"), None))];
    backfill_in_place(&mut resumed, &mut checkpoint.clone());
    let out = serde_json::to_value(resumed).unwrap();
    assert_eq!(subjects(&out), vec![vec![Some("First".to_owned())]]);
}
