//! Transcripts for the turn-stamp tests, and [`stamps`], which reads them back.
//! Every transcript a test stamps is also streamed to a live client block by
//! block and paged container by container, so each test covers all three paths.

use mainframe_types::acp::extensions::TurnItemMeta;
use mainframe_types::display::{DisplayContent, DisplayMessage, DisplayNode};
use serde_json::{Value, json};

use super::{LiveTurns, last_turn_id, stamp_of, turn_spans};
use crate::encoder::{EncodedItem, encode_containers};
use crate::history_window::encode_range;

pub(crate) fn message(id: &str, kind: &str, content: Value, meta: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": kind, "timestamp": "t",
        "content": content, "metadata": meta,
    }))
    .unwrap()
}

pub(crate) fn user(id: &str) -> DisplayMessage {
    message(id, "user", json!([text(id)]), Value::Null)
}

pub(crate) fn reply(id: &str, content: Value) -> DisplayMessage {
    message(id, "assistant", content, Value::Null)
}

pub(crate) fn text(text: &str) -> Value {
    json!({"type": "text", "text": text})
}

/// A call to `name`; `result` is its text and whether it failed.
pub(crate) fn call(id: &str, name: &str, input: Value, result: Option<(&str, bool)>) -> Value {
    let mut call = json!({"type": "tool_call", "id": id, "name": name, "input": input,
        "category": "default"});
    if let Some((content, is_error)) = result {
        call["result"] = json!({"content": content, "isError": is_error});
    }
    call
}

pub(crate) fn bash(id: &str, command: &str, failed: bool) -> Value {
    call(
        id,
        "Bash",
        json!({ "command": command }),
        Some(("out", failed)),
    )
}

/// A `delegate_task` call whose result names `task`: the task's card.
pub(crate) fn delegate(id: &str, task: &str) -> Value {
    let input = json!({"title": "Audit"});
    task_card(id, "mcp__mainframe__delegate_task", input, task)
}

pub(crate) fn task_card(id: &str, tool: &str, input: Value, task: &str) -> Value {
    let result = json!({"taskId": task, "childChatId": "k"}).to_string();
    call(id, tool, input, Some((&result, false)))
}

/// The text a finished task's result is delivered as.
pub(crate) fn task_result(task: &str, status: &str) -> Value {
    text(&format!(
        "<mainframe-task-result task=\"{task}\" chat=\"k\" status=\"{status}\">done</mainframe-task-result>"
    ))
}

pub(crate) fn agent(id: &str, calls: Value) -> Value {
    json!({"type": "task_group", "agentId": id, "taskArgs": {"prompt": "look"}, "calls": calls})
}

/// A record of the provider turn `turn`, shown at `path` (one of the sub-agent
/// `p`'s when the path is nested).
pub(crate) fn source(path: &[usize], provider: &str, turn: &str) -> Value {
    let mut source = json!({"path": path, "sourceMessageId": format!("r{path:?}"),
        "sourceBlockIndex": 0,
        "presentation": {"version": 1, "provider": provider, "turnId": turn,
            "state": "completed", "finalEligible": true}});
    if path.len() > 1 {
        source["presentation"]["parentToolUseId"] = json!("p");
    }
    source
}

pub(crate) fn sourced(sources: &[Value]) -> Value {
    json!({"presentationSources": {"version": 1, "sources": sources}})
}

/// Applies `steps` as live revisions to a client holding the first one, and
/// checks after each that the client holds the full encoding. Returns the
/// ordinals each revision sent.
pub(crate) fn replay(steps: &[Vec<DisplayMessage>]) -> Vec<Vec<usize>> {
    let mut client = encode_containers(&steps[0], None);
    let mut live = LiveTurns::seeded(&steps[0], &client);
    let mut sent = Vec::new();
    for pair in steps.windows(2) {
        let (before, after) = (&pair[0], &pair[1]);
        let changed = (0..after.len()).filter(|&i| before.get(i) != Some(&after[i]));
        let changes = live.apply(after, changed, None);
        client.resize_with(after.len(), Vec::new);
        sent.push(changes.iter().map(|(ordinal, _)| *ordinal).collect());
        for (ordinal, items) in changes {
            client[ordinal] = items;
        }
        assert_eq!(client, encode_containers(after, None), "live: {after:#?}");
        assert_eq!(live.last_turn_id(after), last_turn_id(after));
    }
    sent
}

/// `messages` arriving one block at a time, and a sub-agent's steps one by one.
fn streamed(messages: &[DisplayMessage]) -> Vec<Vec<DisplayMessage>> {
    let mut steps = vec![Vec::new()];
    for (at, message) in messages.iter().enumerate() {
        for (count, block) in message.content.iter().enumerate() {
            let calls = match block {
                DisplayContent::Node(DisplayNode::TaskGroup { calls, .. }) => calls.len(),
                _ => 0,
            };
            for shown in 0..=calls {
                let mut step = messages[..=at].to_vec();
                step[at].content.truncate(count + 1);
                if let DisplayContent::Node(DisplayNode::TaskGroup { calls, .. }) =
                    &mut step[at].content[count]
                {
                    calls.truncate(shown);
                }
                steps.push(step);
            }
        }
    }
    steps
}

/// Every item's id and stamp, the same streamed, paged and encoded whole.
pub(crate) fn stamps(messages: &[DisplayMessage]) -> Vec<(String, TurnItemMeta)> {
    replay(&streamed(messages));
    let full = encode_containers(messages, None);
    for at in 0..messages.len() {
        let page = encode_range(messages, None, at, at + 1);
        assert_eq!(page, full[at..=at], "the page of container {at}");
    }
    let last = turn_spans(messages).pop();
    let last = last.map(|span| format!("turn:{}", messages[span.start].id));
    assert_eq!(last_turn_id(messages), last);
    stamps_of(&full)
}

pub(crate) fn stamps_of(containers: &[Vec<EncodedItem>]) -> Vec<(String, TurnItemMeta)> {
    containers
        .iter()
        .flatten()
        .map(|item| (item.id().to_string(), stamp_of(item).unwrap()))
        .collect()
}

/// A stamp as `id turn/part role`, then whatever else it carries.
pub(crate) fn line((id, stamp): &(String, TurnItemMeta)) -> String {
    let Value::Object(mut stamp) = serde_json::to_value(stamp).unwrap() else {
        panic!("a stamp is an object");
    };
    let mut take = |key: &str| stamp.remove(key).unwrap();
    let mut line = format!("{id} {}/{} {}", take("id"), take("part"), take("role"));
    for (key, value) in stamp {
        line.push_str(&format!(" {key}={value}"));
    }
    line.replace('"', "")
}

/// [`stamps`], one [`line`] each.
pub(crate) fn lines(messages: &[DisplayMessage]) -> Vec<String> {
    stamps(messages).iter().map(line).collect()
}
