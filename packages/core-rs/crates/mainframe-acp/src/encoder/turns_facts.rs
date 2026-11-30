//! What the turn stamp reads of an encoded item, and how it is written.

use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, TurnItemMeta};
use serde_json::Value;

use super::super::{EncodedItem, ItemRole};

pub(crate) fn ns(item: &EncodedItem) -> Option<&serde_json::Map<String, Value>> {
    match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => {
            meta.as_ref()?.get(MAINFRAME_META_NAMESPACE)?.as_object()
        }
    }
}

fn is_child(item: &EncodedItem) -> bool {
    ns(item).is_some_and(|ns| ns.contains_key("parentToolCallId"))
}

fn is_marker(item: &EncodedItem) -> bool {
    ns(item).is_some_and(|ns| {
        [
            "kind",
            "skillLoaded",
            "isCompacted",
            "compaction",
            "providerSwitch",
            "errorText",
        ]
        .iter()
        .any(|key| ns.contains_key(*key))
    })
}

/// What an item is to the role pass: all `stamps` reads of it, so a caller
/// can keep these instead of the encoded items (`LiveTurns`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Fact {
    /// A user message: the prompt, or a steered one.
    Prompt,
    Marker,
    /// A sub-agent's own step or prose.
    Child,
    /// The agent's own prose.
    Prose,
    /// The agent's own thinking or tool call.
    Step,
    /// A call that asks the user (a question, a plan to approve): drawn on
    /// the spine, and the prose before it is an answer.
    Ask,
}

/// A call that asks the user: a question, or a plan to approve.
pub(crate) fn is_ask_tool(title: &str) -> bool {
    matches!(title, "AskUserQuestion" | "ExitPlanMode")
}

/// Event tools: drawn on the turn's spine, outside its folded work.
pub(crate) fn is_marker_tool(title: &str) -> bool {
    is_ask_tool(title)
        || matches!(
            title,
            "Skill"
                | "ScheduleWakeup"
                | "CronCreate"
                | "CronDelete"
                | "CronList"
                | "Monitor"
                | "EnterWorktree"
                | "ExitWorktree"
                | "PushNotification"
        )
}

pub(crate) fn fact(item: &EncodedItem) -> Fact {
    if is_child(item) && !matches!(scope_fact(item), Fact::Prompt | Fact::Marker) {
        return Fact::Child;
    }
    scope_fact(item)
}

/// What `item` is to the role pass of its own scope: a sub-agent's item read
/// as its sub-agent's transcript reads it (`turns_scopes.rs`).
pub(crate) fn scope_fact(item: &EncodedItem) -> Fact {
    match item {
        EncodedItem::Message {
            role: ItemRole::User,
            ..
        } => Fact::Prompt,
        _ if is_marker(item) => Fact::Marker,
        EncodedItem::Message { .. } => Fact::Prose,
        EncodedItem::ToolCall { title, .. } if is_ask_tool(title) => Fact::Ask,
        EncodedItem::ToolCall { title, .. } if is_marker_tool(title) => Fact::Marker,
        _ => Fact::Step,
    }
}

/// `item` as the window budget's roles read it (`turns_budget.rs`): calls
/// that ask the user or mark an event count as steps.
pub(crate) fn budget_fact(item: &EncodedItem) -> Fact {
    match fact(item) {
        Fact::Ask => Fact::Step,
        Fact::Marker if !is_marker(item) => Fact::Step,
        other => other,
    }
}

/// The stamp `annotate` left on `item`, if any.
pub(crate) fn stamp_of(item: &EncodedItem) -> Option<TurnItemMeta> {
    serde_json::from_value(ns(item)?.get("turn")?.clone()).ok()
}

pub(crate) fn stamp(item: &mut EncodedItem, turn: TurnItemMeta) {
    let meta = match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => meta,
    };
    let Ok(value) = serde_json::to_value(turn) else {
        return;
    };
    let ns = meta
        .get_or_insert_with(|| serde_json::json!({ MAINFRAME_META_NAMESPACE: {} }))
        .as_object_mut()
        .and_then(|outer| {
            outer
                .entry(MAINFRAME_META_NAMESPACE)
                .or_insert_with(|| serde_json::json!({}))
                .as_object_mut()
        });
    if let Some(ns) = ns {
        ns.insert("turn".into(), value);
    }
}

/// `held` carrying `fresh`'s turn stamp, when the two stamps differ: what a
/// client holding `held` must be sent so its stamp matches a later encoding
/// (`SessionState::restamp_held`). Everything else stays as `held` has it.
pub fn restamped(held: &EncodedItem, fresh: &EncodedItem) -> Option<EncodedItem> {
    let fresh_turn = ns(fresh).and_then(|ns| ns.get("turn"));
    if ns(held).and_then(|ns| ns.get("turn")) == fresh_turn {
        return None;
    }
    let mut item = held.clone();
    let meta = match &mut item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => meta,
    };
    let outer = meta
        .get_or_insert_with(|| serde_json::json!({}))
        .as_object_mut()?;
    let ns = outer
        .entry(MAINFRAME_META_NAMESPACE)
        .or_insert_with(|| serde_json::json!({}))
        .as_object_mut()?;
    match fresh_turn {
        Some(turn) => ns.insert("turn".into(), turn.clone()),
        None => ns.remove("turn"),
    };
    Some(item)
}
