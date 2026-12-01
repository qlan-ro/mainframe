//! Shared helpers for the #467 live-vs-history turn parity tests.
//!
//! A *turn* here is what `mainframe_acp::turn_window` already calls one: the
//! span from a visible user message to the next, with the containers before
//! the first user message as a leading turn. Each turn is compared as the list
//! of ACP items the facade would put on the wire for it (`encode`), so a
//! mismatch is exactly what a client would see differ between watching the
//! turn live and reopening it.
//!
//! Two comparison levels:
//! - [`Level::Structure`]: what the transcript draws (ids, kinds, titles,
//!   status, content, sub-agent attribution, tool groups). Message metadata and
//!   presentation provenance are left out.
//! - [`Level::Full`]: every field. Only the display timestamp (minted on live
//!   receipt; history carries the provider's) and the daemon-observed tool
//!   timing (live-only by design, see `live_vs_cold_reload_golden.rs`) are
//!   dropped.
#![allow(dead_code, reason = "Each parity test binary uses a subset")]

use mainframe_acp::encoder::{EncodedItem, encode_containers};
use mainframe_acp::turn_window::turn_starts;
use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use mainframe_types::display::{DisplayMessage, ToolCategories};
use serde_json::Value;
use std::collections::HashSet;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Level {
    Structure,
    Full,
}

fn set(names: &[&str]) -> HashSet<String> {
    names.iter().map(|n| (*n).to_string()).collect()
}

/// `ClaudeAdapter::get_tool_categories`, restated (building the adapter would
/// probe the CLI).
pub fn claude_categories() -> ToolCategories {
    ToolCategories {
        explore: set(&["Read", "Glob", "Grep", "LS"]),
        hidden: set(&[
            "TodoWrite",
            "TaskCreate",
            "TaskUpdate",
            "TaskList",
            "TaskGet",
            "TaskOutput",
            "TaskStop",
            "EnterPlanMode",
            "AskUserQuestion",
            "ToolSearch",
        ]),
        progress: set(&["TaskCreate", "TaskUpdate"]),
        subagent: set(&["Task", "Agent"]),
    }
}

/// `CodexAdapter::get_tool_categories`, restated.
pub fn codex_categories() -> ToolCategories {
    ToolCategories {
        explore: HashSet::new(),
        hidden: set(&["todo_list"]),
        progress: set(&["todo_list"]),
        subagent: set(&["CollabAgent"]),
    }
}

#[path = "live_chat.rs"]
mod live_chat;
pub use live_chat::LiveChat;

pub fn meta_mut(item: &mut EncodedItem) -> &mut Option<Value> {
    match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => meta,
    }
}

const STRUCTURE_ONLY_DROPPED: &[&str] = &["messageMeta", "presentationSources", "streaming"];
const ALWAYS_DROPPED: &[&str] = &["timestamp", "toolCallTiming"];

fn normalize(mut item: EncodedItem, level: Level) -> EncodedItem {
    if let Some(meta) = meta_mut(&mut item).as_mut() {
        normalize_ns(meta, level);
    }
    item
}

/// Drop what `level` leaves out of an item's `_meta`.
fn normalize_ns(meta: &mut Value, level: Level) {
    let ns = meta
        .get_mut(MAINFRAME_META_NAMESPACE)
        .and_then(Value::as_object_mut);
    if let Some(ns) = ns {
        for key in ALWAYS_DROPPED {
            ns.remove(*key);
        }
        if level == Level::Structure {
            for key in STRUCTURE_ONLY_DROPPED {
                ns.remove(*key);
            }
        }
    }
}

/// The turn rows the facade sends a turn-rows client for the display list
/// (`mainframe_acp::turn_rows`: each sub-agent card with its preview,
/// decision 2), each row as the encoded items its frames were created from,
/// normalized to `level`.
pub fn turns(display: &[DisplayMessage], level: Level) -> Vec<Vec<EncodedItem>> {
    rows::turns(display)
        .into_iter()
        .map(|turn| {
            turn.into_iter()
                .map(|item| normalize(item, level))
                .collect()
        })
        .collect()
}

/// The turn rows themselves, as JSON with each item's meta normalized to
/// `level`: what a turn-rows client receives, state aside.
pub fn row_values(display: &[DisplayMessage], level: Level) -> Vec<Value> {
    rows::values(display, |meta| normalize_ns(meta, level))
}

#[path = "rows.rs"]
mod rows;

/// `turns` without the sub-agent preview trim: the whole item stream today's
/// clients consume, every sub-agent step included.
pub fn stream_turns(display: &[DisplayMessage], level: Level) -> Vec<Vec<EncodedItem>> {
    let starts = turn_starts(display);
    let containers = encode_containers(display, None);
    let mut out: Vec<Vec<EncodedItem>> = Vec::new();
    for (index, items) in containers.into_iter().enumerate() {
        if starts[index] || out.is_empty() {
            out.push(Vec::new());
        }
        out.last_mut()
            .unwrap()
            .extend(items.into_iter().map(|item| normalize(item, level)));
    }
    out
}

/// `turns` at [`Level::Full`] without `presentationSources`. For Claude that
/// provenance is live observation, like tool timing: its state, timing and
/// final-answer marks come from the stream's `result` event, which no
/// transcript records. The turn split it once carried rides `turnGroup`,
/// which both paths stamp and which this keeps.
pub fn full_turns_without_live_presentation(display: &[DisplayMessage]) -> Vec<Vec<EncodedItem>> {
    without_live_presentation(turns(display, Level::Full))
}

/// `turns` (or `stream_turns`) with `presentationSources` dropped.
pub fn without_live_presentation(turns: Vec<Vec<EncodedItem>>) -> Vec<Vec<EncodedItem>> {
    turns
        .into_iter()
        .map(|turn| {
            turn.into_iter()
                .map(|mut item| {
                    if let Some(ns) = meta_mut(&mut item)
                        .as_mut()
                        .and_then(|meta| meta.get_mut(MAINFRAME_META_NAMESPACE))
                        .and_then(Value::as_object_mut)
                    {
                        ns.remove("presentationSources");
                    }
                    item
                })
                .collect()
        })
        .collect()
}

/// The turns with user prompts left out, for comparisons where the prompt's
/// id is a known, separately tested divergence.
pub fn agent_turns(display: &[DisplayMessage], level: Level) -> Vec<Vec<EncodedItem>> {
    without_prompts(turns(display, level))
}

/// `turns` (or `stream_turns`) with user prompts left out.
pub fn without_prompts(turns: Vec<Vec<EncodedItem>>) -> Vec<Vec<EncodedItem>> {
    turns
        .into_iter()
        .map(|turn| {
            turn.into_iter()
                .filter(|item| {
                    !matches!(
                        item,
                        EncodedItem::Message {
                            role: mainframe_acp::ItemRole::User,
                            ..
                        }
                    )
                })
                .collect()
        })
        .collect()
}

/// Asserts turn-by-turn equality, naming the first turn and item that differ
/// so a failure reads as a divergence, not a wall of JSON.
pub fn assert_turns_eq(live: &[Vec<EncodedItem>], history: &[Vec<EncodedItem>], what: &str) {
    assert_eq!(
        live.len(),
        history.len(),
        "{what}: live has {} turns, history {}",
        live.len(),
        history.len()
    );
    for (index, (l, h)) in live.iter().zip(history).enumerate() {
        let live_ids: Vec<&str> = l.iter().map(EncodedItem::id).collect();
        let history_ids: Vec<&str> = h.iter().map(EncodedItem::id).collect();
        assert_eq!(
            live_ids, history_ids,
            "{what}: turn {index} item ids differ (live vs history)"
        );
        for (li, hi) in l.iter().zip(h) {
            assert_eq!(
                li,
                hi,
                "{what}: turn {index} item {} differs (live vs history)",
                li.id()
            );
        }
    }
}

/// Item ids per turn, for divergence messages.
pub fn ids(turns: &[Vec<EncodedItem>]) -> Vec<Vec<String>> {
    turns
        .iter()
        .map(|t| t.iter().map(|i| i.id().to_string()).collect())
        .collect()
}

/// Remaps an adapter's history rows to the Mainframe chat id, as
/// `chat_manager::shared::remap_history` does before caching.
pub fn remap(
    rows: Vec<mainframe_types::chat::ChatMessage>,
    chat_id: &str,
) -> Vec<mainframe_types::chat::ChatMessage> {
    rows.into_iter()
        .map(|mut m| {
            m.chat_id = chat_id.to_string();
            m
        })
        .collect()
}

/// A turn whose live presentation completed reads its duration and end only
/// live: they come from the stream's `result` (`duration_ms`, success), which
/// a Claude transcript never records. Headless transcripts write no
/// `turn_duration` record either, record timestamps measure something other
/// than `duration_ms`, and an `end_turn` record alone does not prove the turn
/// succeeded (`presentation_history.rs`), so history cannot rebuild them. A
/// background reply's turn is such a turn (its prompt is not replayed, so its
/// epoch stays valid); everything else of it agrees.
pub fn without_presented_facts(mut turns: Vec<Vec<EncodedItem>>) -> Vec<Vec<EncodedItem>> {
    for item in turns.iter_mut().flatten() {
        if let Some(turn) = meta_mut(item)
            .as_mut()
            .and_then(|meta| meta.get_mut("_mainframe.dev"))
            .and_then(|ns| ns.get_mut("turn"))
            .and_then(Value::as_object_mut)
        {
            turn.remove("facts");
        }
    }
    turns
}
