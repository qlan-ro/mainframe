//! `TurnItemMeta::completes`: work a later container says ended lands on the
//! call that started it, the same live as in a full encoding (history).
use super::*;
use mainframe_types::acp::extensions::{CompletionStatus, TurnCompletion};

fn delegate(id: &str, task: &str) -> Value {
    json!({"type": "tool_call", "id": id, "name": "mcp__mainframe__delegate_task",
        "input": {"title": "Audit"}, "category": "default",
        "result": {"content": format!("{{\"taskId\":\"{task}\",\"childChatId\":\"k\"}}"),
            "isError": false}})
}

fn delivered(task: &str, status: &str) -> DisplayMessage {
    let body = format!(
        "<mainframe-task-result task=\"{task}\" chat=\"k\" status=\"{status}\">done</mainframe-task-result>"
    );
    message("r1", "user", json!([text(&body)]), json!(null))
}

/// A reply to a hidden prompt: what woke the agent, and the call it reports ended.
fn woken(id: &str, call: &str, status: &str) -> DisplayMessage {
    let meta = json!({"turnGroup": "hidden-1", "hiddenPromptEvent": "Background task finished",
        "endedTasks": [{"call": call, "status": status}]});
    message(id, "assistant", json!([text("It finished.")]), meta)
}

fn stamps_of(messages: &[DisplayMessage]) -> Vec<Vec<TurnItemMeta>> {
    encode_containers(messages, None)
        .iter()
        .map(|items| items.iter().filter_map(stamp_of).collect())
        .collect()
}

fn ended(call: &str, status: CompletionStatus) -> Option<Vec<TurnCompletion>> {
    Some(vec![TurnCompletion::new(call, status)])
}

#[test]
fn a_delivered_result_names_its_launching_call_from_a_new_turn_after_a_later_prompt() {
    let messages = vec![
        user("u1"),
        reply("a1", json!([delegate("d1", "T1"), text("Started.")])),
        user("u2"),
        reply("a2", json!([text("Sure.")])),
        delivered("T1", "failed"),
        reply("a3", json!([text("It failed.")])),
    ];
    let steps: Vec<_> = (1..=messages.len())
        .map(|end| messages[..end].to_vec())
        .collect();
    replay(&steps);
    let stamps = stamps_of(&messages);
    // The result opens a turn of its own, after the viewer's own turn in between.
    assert_eq!(stamps[4][0].id, "turn:r1");
    assert_eq!(stamps[4][0].part, 0);
    assert_eq!(stamps[5][0].id, "turn:r1");
    // It names the call in the turn that started the work, not the turn that is current.
    assert_eq!(
        stamps[4][0].completes,
        ended("d1", CompletionStatus::Failed)
    );
    assert_eq!(stamps[1][0].completes, None);
}

#[test]
fn a_hidden_prompts_reply_opens_a_turn_and_names_the_background_call() {
    let messages = vec![
        user("u1"),
        reply(
            "a1",
            json!([tool("bg"), text("Running it in the background.")]),
        ),
        woken("h1", "bg", "completed"),
    ];
    let steps: Vec<_> = (1..=messages.len())
        .map(|end| messages[..end].to_vec())
        .collect();
    replay(&steps);
    let stamps = stamps_of(&messages);
    assert_eq!(stamps[1][0].id, "turn:u1");
    assert_eq!(stamps[2][0].id, "turn:h1");
    assert_eq!(
        stamps[2][0].completes,
        ended("bg", CompletionStatus::Completed)
    );
}

#[test]
fn a_cards_own_completion_lands_on_the_card() {
    let card = json!({"type": "tool_call", "id": "card", "name": "CollabAgent",
        "input": {"prompt": "look"}, "category": "default",
        "result": {"content": "Sub-agent completed", "isError": false}});
    let meta = json!({"subagentFacts": {"card": {"completion": "completed"}}});
    let messages = vec![
        user("u1"),
        message("a1", "assistant", json!([card, text("Spawned.")]), meta),
    ];
    let steps = vec![messages[..1].to_vec(), messages.clone()];
    replay(&steps);
    let stamps = stamps_of(&messages);
    assert_eq!(
        stamps[1][0].completes,
        ended("card", CompletionStatus::Completed)
    );
    assert_eq!(stamps[1][1].completes, None);
}

#[test]
fn a_steered_result_keeps_the_current_turn_and_names_the_launching_call() {
    let mut result = delivered("T1", "completed");
    result.metadata = Some(serde_json::from_value(json!({"steered": true})).unwrap());
    let messages = vec![
        user("u1"),
        reply("a1", json!([delegate("d1", "T1"), text("Started.")])),
        user("u2"),
        reply("a2", json!([text("Working.")])),
        result,
        reply("a3", json!([text("It finished.")])),
    ];
    let steps: Vec<_> = (1..=messages.len())
        .map(|end| messages[..end].to_vec())
        .collect();
    replay(&steps);
    let stamps = stamps_of(&messages);
    assert_eq!(stamps[4][0].id, "turn:u2");
    assert_eq!(stamps[5][0].id, "turn:u2");
    assert_eq!(
        stamps[4][0].completes,
        ended("d1", CompletionStatus::Completed)
    );
}
