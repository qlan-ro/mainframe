use crate::thread_registry::AgentMetadata;
use crate::transcript_presentation::{context, item_phase};
use crate::types::{ThreadItem, ThreadReadTurn};
use mainframe_types::chat::{ChatMessage, ChatMessageType};
use mainframe_types::transcript_presentation::*;
use std::collections::{HashMap, HashSet};

pub(crate) fn convert_turns(
    turns: &[ThreadReadTurn],
    thread: &str,
    children: &crate::history_load::Children,
    agents: &HashMap<String, AgentMetadata>,
) -> Vec<ChatMessage> {
    let items = turns.iter().flat_map(|t| &t.items);
    let mut messages =
        crate::history_convert::convert_thread_items(items, thread, children, agents);
    let membership = membership(turns, thread);
    crate::turn_times::stamp(&mut messages, turns);
    let steered: HashSet<_> = turns
        .iter()
        .flat_map(|turn| {
            turn.items
                .iter()
                .filter_map(|item| match item {
                    ThreadItem::UserMessage(user) => Some(crate::history::prompt_id(user)),
                    _ => None,
                })
                .skip(1)
        })
        .collect();
    for message in &mut messages {
        if message.r#type == ChatMessageType::User && steered.contains(message.id.as_str()) {
            message
                .metadata
                .get_or_insert_default()
                .insert("steered".into(), serde_json::Value::Bool(true));
        }
        // A child's step was stamped from its own thread's turns as its card
        // emitted it; the parent's turns never reach it.
        if message.r#type != ChatMessageType::Assistant || card_of(message).is_some() {
            continue;
        }
        if let Some(Some(context)) = membership.get(&message.id)
            && let Ok(value) = serde_json::to_value(context)
        {
            message
                .metadata
                .get_or_insert_default()
                .insert(PRESENTATION_CONTEXT_KEY.into(), value);
        }
    }
    messages
}
/// Stamp a child's step with its own thread's turn, under the card that shows
/// it, as live stamps it (#467). `steps` is that one child's membership.
pub(crate) fn stamp_child_step(
    message: &mut ChatMessage,
    steps: &HashMap<String, Option<TranscriptPresentation>>,
    card: &str,
) {
    if message.r#type != ChatMessageType::Assistant {
        return;
    }
    let Some(Some(context)) = steps.get(&message.id) else {
        return;
    };
    let mut context = context.clone();
    context.parent_tool_use_id = Some(card.to_string());
    if let Ok(value) = serde_json::to_value(context) {
        message
            .metadata
            .get_or_insert_default()
            .insert(PRESENTATION_CONTEXT_KEY.into(), value);
    }
}
/// The steps under one sub-agent card as a transcript of their own, each a
/// group by itself so a client can page them.
pub(crate) fn card_steps(messages: Vec<ChatMessage>, card: &str) -> Vec<ChatMessage> {
    messages
        .into_iter()
        .filter(|message| card_of(message).as_deref() == Some(card))
        .map(|mut message| {
            message.content = message
                .content
                .into_iter()
                .map(|block| crate::history::set_parent(block, None))
                .collect();
            if message.r#type == ChatMessageType::Assistant {
                let meta = message.metadata.get_or_insert_default();
                if let Some(context) = meta
                    .get_mut(PRESENTATION_CONTEXT_KEY)
                    .and_then(serde_json::Value::as_object_mut)
                {
                    context.remove("parentToolUseId");
                }
                meta.insert(TURN_GROUP_KEY.into(), message.id.clone().into());
            }
            message
        })
        .collect()
}
/// The card a child's step sits under: its blocks' `parentToolUseId`.
fn card_of(message: &ChatMessage) -> Option<String> {
    message.content.iter().find_map(|block| {
        let value = serde_json::to_value(block).ok()?;
        Some(value.get("parentToolUseId")?.as_str()?.to_string())
    })
}
pub(crate) fn membership(
    turns: &[ThreadReadTurn],
    thread: &str,
) -> HashMap<String, Option<TranscriptPresentation>> {
    let mut result = HashMap::new();
    for turn in turns {
        let Some(base) = context(thread, &turn.id, None, &turn.status, &turn.timing) else {
            continue;
        };
        for item in &turn.items {
            let Ok(value) = serde_json::to_value(item) else {
                continue;
            };
            let (phase, eligible) = item_phase(&value);
            let mut p = base.clone();
            p.phase = phase;
            p.final_eligible = eligible;
            for id in source_ids(item, &value) {
                result
                    .entry(id)
                    .and_modify(|previous| *previous = None)
                    .or_insert(Some(p.clone()));
            }
        }
    }
    result
}
fn source_ids(item: &ThreadItem, value: &serde_json::Value) -> Vec<String> {
    match item {
        ThreadItem::FileChange(f) => f
            .changes
            .iter()
            .enumerate()
            .map(|(i, _)| format!("{}:{i}", f.id))
            .collect(),
        ThreadItem::AgentMessage(_)
        | ThreadItem::Plan(_)
        | ThreadItem::Reasoning(_)
        | ThreadItem::CommandExecution(_)
        | ThreadItem::McpToolCall(_)
        | ThreadItem::DynamicToolCall(_)
        | ThreadItem::WebSearch(_)
        | ThreadItem::ImageGeneration(_) => value
            .get("id")
            .and_then(serde_json::Value::as_str)
            .filter(|id| !id.is_empty())
            .map(|id| vec![id.to_string()])
            .unwrap_or_default(),
        // A started sub-agent opens its card under the activity's id, live and
        // on reload, so the card carries the turn it opened in (#467).
        ThreadItem::SubAgentActivity(a) if a.kind == "started" && !a.id.is_empty() => {
            vec![a.id.clone()]
        }
        ThreadItem::MainframeQuestion(q) => vec![q.id.clone()],
        _ => Vec::new(),
    }
}
