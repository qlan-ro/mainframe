//! What the turn facts read of a call's arguments and result text.

use std::hash::{DefaultHasher, Hash, Hasher};

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::tool_call::ToolCallContent;
use serde_json::Value;

use super::names::{is_line_end, trim_start_js};

/// A call's result text (its text blocks, joined), read only when a rule
/// needs it: most calls never do.
pub(super) struct ResultText<'a> {
    content: &'a [ToolCallContent],
    joined: std::cell::OnceCell<std::borrow::Cow<'a, str>>,
}

impl<'a> ResultText<'a> {
    pub(super) fn new(content: &'a [ToolCallContent]) -> Self {
        Self {
            content,
            joined: std::cell::OnceCell::new(),
        }
    }

    pub(super) fn get(&self) -> &str {
        self.joined.get_or_init(|| {
            let mut texts = self.content.iter().filter_map(|entry| match entry {
                ToolCallContent::Content {
                    content: ContentBlock::Text { text, .. },
                } => Some(text.as_str()),
                _ => None,
            });
            match (texts.next(), texts.next()) {
                (None, _) => std::borrow::Cow::Borrowed(""),
                (Some(only), None) => std::borrow::Cow::Borrowed(only),
                (Some(first), Some(second)) => {
                    let mut joined = String::from(first);
                    joined.push_str(second);
                    texts.for_each(|text| joined.push_str(text));
                    std::borrow::Cow::Owned(joined)
                }
            }
        })
    }
}

fn starts_with_ignore_case(text: &str, prefix: &str) -> bool {
    text.get(..prefix.len())
        .is_some_and(|head| head.eq_ignore_ascii_case(prefix))
}

fn strip<'a>(text: &'a str, prefix: &str) -> Option<&'a str> {
    starts_with_ignore_case(text, prefix).then(|| &text[prefix.len()..])
}

/// The CLI's own words for a command it moved to the background by itself
/// (the desktop's `BACKGROUNDED`, case-insensitive): the whole result read,
/// and `.*` never crossing a line end.
fn backgrounded(text: &str) -> bool {
    let text = trim_start_js(text);
    if !starts_with_ignore_case(text, "command ") {
        return false;
    }
    let rest = &text["command ".len()..];
    let running = strip(rest, "is ").unwrap_or(rest);
    let running = strip(running, "still ").unwrap_or(running);
    if let Some(after) = strip(running, "running in ") {
        let after = strip(after, "the ").unwrap_or(after);
        return starts_with_ignore_case(after, "background with id");
    }
    if let Some(after) = strip(rest, "did not complete within ") {
        let line = after.find(is_line_end).map_or(after, |end| &after[..end]);
        return line
            .to_ascii_lowercase()
            .contains(" and was moved to the background");
    }
    if let Some(after) = strip(rest, "was ") {
        let after = strip(after, "automatically ")
            .or_else(|| strip(after, "manually "))
            .unwrap_or(after);
        return starts_with_ignore_case(after, "backgrounded")
            || starts_with_ignore_case(after, "moved to the background");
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
pub(super) fn launched_only(name: &str, args: &Value, result: &ResultText<'_>) -> bool {
    match name {
        "Bash" => {
            args.get("run_in_background") == Some(&Value::Bool(true)) || backgrounded(result.get())
        }
        "Task" | "CollabAgent" => resumed_agent(result.get()) || agent_launched(result.get()),
        _ => false,
    }
}

/// Arguments that change nothing a command or an agent does.
const INCIDENTAL: [&str; 3] = ["description", "timeout", "run_in_background"];

/// One field's hash, so an object hashes the same whatever its key order.
fn field_hash(key: &str, value: &Value) -> u64 {
    let mut hasher = DefaultHasher::new();
    key.hash(&mut hasher);
    hash_canonical(value, &mut hasher);
    hasher.finish()
}

/// Hash `value` so that two values hash alike exactly when the desktop's
/// `JSON.stringify(canonical(…))` writes them alike: objects whatever their
/// key order, numbers by their JavaScript value (`1` and `1.0` alike, `-0`
/// as `0`), and `false`, `null` and `0` all apart.
fn hash_canonical(value: &Value, hasher: &mut DefaultHasher) {
    match value {
        Value::Object(fields) => {
            7u8.hash(hasher);
            fields
                .iter()
                .fold(0u64, |sum, (key, value)| {
                    sum.wrapping_add(field_hash(key, value))
                })
                .hash(hasher);
        }
        Value::Array(values) => {
            8u8.hash(hasher);
            values.len().hash(hasher);
            for value in values {
                hash_canonical(value, hasher);
            }
        }
        Value::String(text) => {
            1u8.hash(hasher);
            text.hash(hasher);
        }
        Value::Bool(flag) => {
            2u8.hash(hasher);
            flag.hash(hasher);
        }
        Value::Null => 0u8.hash(hasher),
        Value::Number(number) => {
            3u8.hash(hasher);
            // A JavaScript number is an f64; adding 0.0 folds -0 into 0.
            let value = number.as_f64().unwrap_or(f64::NAN) + 0.0;
            value.to_bits().hash(hasher);
        }
    }
}

/// What "retried" compares: the tool and its arguments, with the incidental
/// ones left out for a command or an agent. A call that names nothing
/// matches no other.
pub(super) fn retry_key(name: &str, call_id: &str, args: &Value) -> u64 {
    let labelled = matches!(name, "Bash" | "Task" | "CollabAgent");
    let mut hasher = DefaultHasher::new();
    name.hash(&mut hasher);
    let mut any = false;
    let fields = args
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(key, _)| !labelled || !INCIDENTAL.contains(&key.as_str()))
        .fold(0u64, |sum, (key, value)| {
            any = true;
            sum.wrapping_add(field_hash(key, value))
        });
    if any {
        fields.hash(&mut hasher);
    } else {
        call_id.hash(&mut hasher);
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
