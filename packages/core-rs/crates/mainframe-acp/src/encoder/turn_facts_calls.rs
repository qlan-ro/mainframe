//! What the turn facts read of a call's arguments and result text.

use std::hash::{DefaultHasher, Hash, Hasher};

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::tool_call::ToolCallContent;
use serde_json::Value;

/// A call's result text: its text blocks, joined.
pub(super) fn result_text(content: &[ToolCallContent]) -> String {
    content
        .iter()
        .filter_map(|entry| match entry {
            ToolCallContent::Content {
                content: ContentBlock::Text { text, .. },
            } => Some(text.as_str()),
            _ => None,
        })
        .collect()
}

fn starts_with_ignore_case(text: &str, prefix: &str) -> bool {
    text.get(..prefix.len())
        .is_some_and(|head| head.eq_ignore_ascii_case(prefix))
}

/// The CLI's own words for a command it moved to the background by itself.
fn backgrounded(text: &str) -> bool {
    let text = text.trim_start();
    let lower = text
        .get(..text.len().min(200))
        .unwrap_or(text)
        .to_ascii_lowercase();
    let Some(rest) = lower.strip_prefix("command ") else {
        return false;
    };
    let running = rest.strip_prefix("is ").unwrap_or(rest);
    let running = running.strip_prefix("still ").unwrap_or(running);
    if let Some(after) = running.strip_prefix("running in ") {
        let after = after.strip_prefix("the ").unwrap_or(after);
        return after.starts_with("background with id");
    }
    if let Some(after) = rest.strip_prefix("did not complete within ") {
        return after.contains(" and was moved to the background");
    }
    if let Some(after) = rest.strip_prefix("was ") {
        let after = after
            .strip_prefix("automatically ")
            .or_else(|| after.strip_prefix("manually "))
            .unwrap_or(after);
        return after.starts_with("backgrounded") || after.starts_with("moved to the background");
    }
    false
}

/// What the CLI answers when it starts an agent in the background.
fn agent_launched(text: &str) -> bool {
    starts_with_ignore_case(text, "Async agent launched")
        || [
            "Agent running",
            "Agent started",
            "Agent is running",
            "Agent is started",
        ]
        .iter()
        .any(|prefix| starts_with_ignore_case(text, prefix))
}

/// The ack a `SendMessage` call returns when it resumed an agent.
pub(super) fn resumed_agent(result: &str) -> bool {
    if !result.trim_start().starts_with('{') {
        return false;
    }
    serde_json::from_str::<Value>(result).is_ok_and(|ack| {
        ack.get("success") == Some(&Value::Bool(true))
            && ack
                .get("resumedAgentId")
                .and_then(Value::as_str)
                .is_some_and(|id| !id.is_empty())
    })
}

/// A call that returned once its work had started: a backgrounded command, an
/// agent launched in the background or resumed.
pub(super) fn launched_only(name: &str, args: &Value, result: &str) -> bool {
    match name {
        "Bash" => args.get("run_in_background") == Some(&Value::Bool(true)) || backgrounded(result),
        "Task" | "CollabAgent" => resumed_agent(result) || agent_launched(result),
        _ => false,
    }
}

/// Arguments that change nothing a command or an agent does.
const INCIDENTAL: [&str; 3] = ["description", "timeout", "run_in_background"];

fn hash_canonical(value: &Value, hasher: &mut DefaultHasher) {
    match value {
        Value::Object(fields) => {
            let mut keys: Vec<&String> = fields.keys().collect();
            keys.sort();
            7u8.hash(hasher);
            for key in keys {
                key.hash(hasher);
                hash_canonical(&fields[key], hasher);
            }
        }
        Value::Array(values) => {
            8u8.hash(hasher);
            values.len().hash(hasher);
            for value in values {
                hash_canonical(value, hasher);
            }
        }
        other => other.to_string().hash(hasher),
    }
}

/// What "retried" compares: the tool and its arguments, with the incidental
/// ones left out for a command or an agent. A call that names nothing
/// matches no other.
pub(super) fn retry_key(name: &str, call_id: &str, args: &Value) -> u64 {
    let labelled = matches!(name, "Bash" | "Task" | "CollabAgent");
    let mut hasher = DefaultHasher::new();
    name.hash(&mut hasher);
    let fields: Vec<(&String, &Value)> = args
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(key, _)| !labelled || !INCIDENTAL.contains(&key.as_str()))
        .collect();
    if fields.is_empty() {
        call_id.hash(&mut hasher);
        return hasher.finish();
    }
    let mut fields = fields;
    fields.sort_by(|a, b| a.0.cmp(b.0));
    for (key, value) in fields {
        key.hash(&mut hasher);
        hash_canonical(value, &mut hasher);
    }
    hasher.finish()
}

/// The tasks whose results a message is made of: every block a
/// `<mainframe-task-result task="…" chat="…" status="…">…</…>`, or none.
pub(crate) fn task_results(text: &str) -> Vec<String> {
    let mut rest = text.trim();
    if !rest.starts_with("<mainframe-task-result ") {
        return Vec::new();
    }
    let mut tasks = Vec::new();
    while !rest.is_empty() {
        let Some(task) = one_result(&mut rest) else {
            return Vec::new();
        };
        tasks.push(task);
        rest = rest.trim_start();
    }
    tasks
}

/// Take one result block off the front of `rest`.
fn one_result(rest: &mut &str) -> Option<String> {
    const CLOSE: &str = "</mainframe-task-result>";
    let open = rest.strip_prefix("<mainframe-task-result task=\"")?;
    let (task, after) = open.split_once('"')?;
    let after = after.strip_prefix(" chat=\"")?;
    let (chat, after) = after.split_once('"')?;
    let after = after.strip_prefix(" status=\"")?;
    let (status, after) = after.split_once("\">")?;
    let valid_id = |id: &str, max: usize| {
        (1..=max).contains(&id.len())
            && id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    };
    let valid_status =
        !status.is_empty() && status.chars().all(|c| c.is_ascii_lowercase() || c == '_');
    if !valid_id(task, 128) || !valid_id(chat, 64) || !valid_status {
        return None;
    }
    let end = after.find(CLOSE)?;
    *rest = &after[end + CLOSE.len()..];
    Some(task.to_string())
}

/// The task a `delegate_task` call's result names: its first JSON object
/// with a `taskId` and a `childChatId`.
pub(crate) fn delegate_task_id(text: &str) -> Option<String> {
    let (start, end) = (text.find('{')?, text.rfind('}')?);
    if end <= start {
        return None;
    }
    let value: Value = serde_json::from_str(&text[start..=end]).ok()?;
    value.get("childChatId")?.as_str()?;
    Some(value.get("taskId")?.as_str()?.to_string())
}
