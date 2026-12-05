//! The facts the turn stamps carry, read through a full encoding.

use mainframe_types::acp::extensions::{
    StepOutcome, TurnChildKind, TurnEnd, TurnFacts, TurnItemMeta,
};
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use crate::encoder::encode_containers;
use crate::encoder::turns::stamp_of;

fn message(id: &str, kind: &str, content: Value, meta: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": kind, "timestamp": "t",
        "content": content, "metadata": meta,
    }))
    .unwrap()
}

fn user(id: &str, text: &str) -> DisplayMessage {
    message(
        id,
        "user",
        json!([{"type": "text", "text": text}]),
        json!(null),
    )
}

fn text(text: &str) -> Value {
    json!({"type": "text", "text": text})
}

fn call(id: &str, name: &str, input: Value, result: Option<(&str, bool)>) -> Value {
    let mut call = json!({"type": "tool_call", "id": id, "name": name, "input": input,
        "category": "default"});
    if let Some((content, is_error)) = result {
        call["result"] = json!({"content": content, "isError": is_error});
    }
    call
}

/// Every item's id and stamp, in order.
fn stamps(messages: &[DisplayMessage]) -> Vec<(String, TurnItemMeta)> {
    encode_containers(messages, None)
        .into_iter()
        .flatten()
        .map(|item| (item.id().to_string(), stamp_of(&item).unwrap()))
        .collect()
}

fn stamp<'a>(stamps: &'a [(String, TurnItemMeta)], id: &str) -> &'a TurnItemMeta {
    &stamps.iter().find(|(item, _)| item == id).unwrap().1
}

fn presented(turn: &str, state: &str, timing: Value) -> Value {
    json!({"presentationSources": {"version": 1, "sources": [{
        "path": [0],
        "sourceMessageId": "s", "sourceBlockIndex": 0,
        "presentation": {"version": 1, "provider": "claude", "turnId": turn,
            "state": state, "finalEligible": true, "timing": timing},
    }]}})
}

#[test]
fn a_failed_step_is_retried_only_when_a_later_same_call_succeeds() {
    let bash = |cmd: &str| json!({"command": cmd, "description": "run"});
    let messages = vec![
        user("u1", "go"),
        message(
            "a1",
            "assistant",
            json!([
                call("t1", "Bash", bash("make"), Some(("boom", true))),
                call("t2", "Bash", bash("make test"), Some(("boom", true))),
                call(
                    "t3",
                    "Bash",
                    json!({"command": "make", "description": "again"}),
                    Some(("ok", false))
                ),
                call(
                    "t4",
                    "Bash",
                    json!({"command": "make test", "run_in_background": true}),
                    Some(("started", false))
                ),
            ]),
            json!(null),
        ),
    ];
    let got = stamps(&messages);
    assert_eq!(stamp(&got, "tool:t1").outcome, Some(StepOutcome::Retried));
    // Only started in the background: it proves nothing.
    assert_eq!(stamp(&got, "tool:t2").outcome, Some(StepOutcome::Failed));
    assert_eq!(stamp(&got, "tool:t3").outcome, None);
}

#[test]
fn calls_that_start_lasting_work_name_their_kind() {
    let messages = vec![
        user("u1", "go"),
        message(
            "a1",
            "assistant",
            json!([
                call(
                    "d1",
                    "mcp__mainframe__delegate_task",
                    json!({"task": "x"}),
                    None
                ),
                call("w1", "Workflow", json!({"name": "w"}), None),
                call("b1", "Bash", json!({"command": "ls"}), None),
            ]),
            json!(null),
        ),
    ];
    let got = stamps(&messages);
    assert_eq!(stamp(&got, "tool:d1").child, Some(TurnChildKind::Task));
    assert_eq!(stamp(&got, "tool:w1").child, Some(TurnChildKind::Workflow));
    assert_eq!(stamp(&got, "tool:b1").child, None);
}

#[test]
fn a_loaded_skill_is_absorbed_by_its_call_and_a_task_result_by_its_card() {
    let card = r#"{"taskId": "task_1", "childChatId": "chat_2", "status": "running"}"#;
    let result = "<mainframe-task-result task=\"task_1\" chat=\"chat_2\" status=\"completed\">\nDone\n</mainframe-task-result>";
    let messages = vec![
        user("u1", "go"),
        message(
            "a1",
            "assistant",
            json!([
                call(
                    "s1",
                    "Skill",
                    json!({"skill": "plugin:review"}),
                    Some(("Launching", false))
                ),
                call(
                    "d1",
                    "mcp__mainframe__delegate_task",
                    json!({"task": "x"}),
                    Some((card, false))
                ),
            ]),
            json!(null),
        ),
        message(
            "sys1",
            "system",
            json!([{"type": "skill_loaded", "skillName": "review", "path": "p", "content": "c"}]),
            json!(null),
        ),
        user("u2", result),
        user(
            "u3",
            "<mainframe-task-result task=\"other\" chat=\"chat_3\" status=\"completed\">x</mainframe-task-result>",
        ),
    ];
    let got = stamps(&messages);
    let skill = got.iter().find(|(id, _)| id.contains("sys1")).unwrap();
    assert_eq!(skill.1.absorbed_by, Some(vec!["s1".to_string()]));
    let delivered = got.iter().find(|(id, _)| id.contains("u2")).unwrap();
    assert_eq!(delivered.1.absorbed_by, Some(vec!["d1".to_string()]));
    // No card for that task anywhere: the result keeps a line of its own.
    let orphan = got.iter().find(|(id, _)| id.contains("u3")).unwrap();
    assert_eq!(orphan.1.absorbed_by, None);
}

#[test]
fn the_turn_facts_ride_its_first_item_only() {
    let timing = json!({"startedAtMs": 1_000, "completedAtMs": 4_000});
    let mut meta = presented("p1", "completed", timing);
    meta["cost_usd"] = json!(0.25);
    let messages = vec![
        user("u1", "go"),
        message("a1", "assistant", json!([text("done")]), meta),
        user("u2", "next"),
    ];
    let got = stamps(&messages);
    assert_eq!(
        got[0].1.facts,
        Some(TurnFacts {
            duration_ms: Some(3_000),
            cost_usd: Some(0.25),
            end: Some(TurnEnd::Finished),
        })
    );
    assert!(got[1].1.facts.is_none());
    // A turn with nothing to say carries none.
    assert!(got[2].1.facts.is_none());
}

#[test]
fn a_turn_ends_as_its_last_provider_turn_or_a_trailing_error_says() {
    let ended = |state: &str| {
        let messages = vec![
            user("u1", "go"),
            message(
                "a1",
                "assistant",
                json!([text("x")]),
                presented("p1", state, json!(null)),
            ),
        ];
        stamps(&messages)[0]
            .1
            .facts
            .as_ref()
            .and_then(|facts| facts.end)
    };
    assert_eq!(ended("completed"), Some(TurnEnd::Finished));
    assert_eq!(ended("failed"), Some(TurnEnd::Error));
    assert_eq!(ended("cancelled"), Some(TurnEnd::Stopped));
    assert_eq!(ended("running"), None);

    let messages = vec![
        user("u1", "go"),
        message("a1", "assistant", json!([text("x")]), json!(null)),
        message(
            "e1",
            "error",
            json!([{"type": "error", "message": "API error"}]),
            json!(null),
        ),
    ];
    assert_eq!(
        stamps(&messages)[0].1.facts.as_ref().and_then(|f| f.end),
        Some(TurnEnd::Error)
    );

    // A step with no outcome and no provider turn: nothing says yet.
    let messages = vec![
        user("u1", "go"),
        message(
            "a1",
            "assistant",
            json!([call("t1", "Bash", json!({}), None)]),
            json!(null),
        ),
    ];
    assert_eq!(
        stamps(&messages)[0].1.facts.as_ref().and_then(|f| f.end),
        None
    );
}

#[test]
fn a_turn_without_provider_timings_sums_its_stream_times() {
    let messages = vec![
        user("u1", "go"),
        message(
            "a1",
            "assistant",
            json!([text("x")]),
            json!({"turnDurationMs": 1_200}),
        ),
        message(
            "a2",
            "assistant",
            json!([text("y")]),
            json!({"turnDurationMs": 300}),
        ),
    ];
    assert_eq!(
        stamps(&messages)[0]
            .1
            .facts
            .as_ref()
            .and_then(|f| f.duration_ms),
        Some(1_500)
    );
}
