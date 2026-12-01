//! What a container says ended of work that outlived the turn which started
//! it (`TurnItemMeta::completes`): a delegated task's delivered result, a
//! background agent's or command's notification (the hidden prompt its reply
//! answers), a Codex sub-agent's completion on its card. Read once per
//! container with the rest of its contribution; the fold links a task to its
//! card (`turn_facts_fold.rs`).

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::extensions::{CompletionStatus, TurnCompletion};
use mainframe_types::transcript_presentation::HIDDEN_PROMPT_TASK_KEY;
use serde_json::{Map, Value};

use super::super::super::{EncodedItem, ItemRole};
use super::super::facts::ns;
use super::text_of;

/// The `subagentFacts` key a Codex card's completion rides on.
pub const COMPLETION_FACT: &str = "completion";

/// The ends one container carries.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Ends {
    /// Delivered task results: the task and how it ended (a prompt container).
    pub tasks: Vec<(String, CompletionStatus)>,
    /// Calls a hidden prompt reports ended (a reply container).
    pub calls: Vec<TurnCompletion>,
    /// Item → the end its own call carries (a Codex card).
    pub items: Vec<(usize, TurnCompletion)>,
}

pub(crate) fn read(items: &[EncodedItem]) -> Ends {
    let mut ends = Ends::default();
    if let Some(EncodedItem::Message {
        role: ItemRole::User,
        content,
        ..
    }) = items.first()
    {
        ends.tasks = delivered(content);
        return ends;
    }
    let none = Map::new();
    let meta = items
        .iter()
        .find_map(|item| ns(item)?.get("messageMeta"))
        .and_then(Value::as_object);
    if let Some(end) = meta.and_then(hidden_prompt_end) {
        ends.calls.push(end);
    }
    for (index, item) in items.iter().enumerate() {
        let EncodedItem::ToolCall { id, .. } = item else {
            continue;
        };
        let ns = ns(item).unwrap_or(&none);
        if ns.contains_key("parentToolCallId") {
            continue;
        }
        let call = ns
            .get("sourceToolCallId")
            .and_then(Value::as_str)
            .unwrap_or(id);
        let status = meta
            .and_then(|meta| meta.get("subagentFacts"))
            .and_then(|facts| facts.get(call))
            .and_then(|facts| facts.get(COMPLETION_FACT))
            .and_then(Value::as_str)
            .and_then(CompletionStatus::parse);
        if let Some(status) = status {
            let call = call.to_string();
            ends.items.push((index, TurnCompletion { call, status }));
        }
    }
    ends
}

fn delivered(content: &[ContentBlock]) -> Vec<(String, CompletionStatus)> {
    mainframe_types::task_result::task_result_statuses(&text_of(content))
        .into_iter()
        .filter_map(|(task, status)| Some((task, CompletionStatus::parse(&status)?)))
        .collect()
}

fn hidden_prompt_end(meta: &Map<String, Value>) -> Option<TurnCompletion> {
    let task = meta.get(HIDDEN_PROMPT_TASK_KEY)?;
    let call = task
        .get("toolUseId")?
        .as_str()
        .filter(|id| !id.is_empty())?;
    let status = CompletionStatus::parse(task.get("status")?.as_str()?)?;
    Some(TurnCompletion {
        call: call.to_string(),
        status,
    })
}
