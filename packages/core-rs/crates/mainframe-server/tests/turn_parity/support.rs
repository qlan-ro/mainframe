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

use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use mainframe_acp::encoder::{EncodedItem, encode_containers, trim_subagent_steps};
use mainframe_acp::turn_window::turn_starts;
use mainframe_chat::chat_surface::{ChatSurface, ChatSurfaceEvent};
use mainframe_chat::{event_handler::EventHandler, message_cache::MessageCache};
use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use mainframe_types::display::{DisplayMessage, ToolCategories};
use serde_json::Value;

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

/// Records the last `DisplayRevision` snapshot: the display list the live
/// facade encodes from.
#[derive(Default)]
pub struct LastRevision(Mutex<Option<Vec<DisplayMessage>>>);

impl LastRevision {
    pub fn messages(&self) -> Vec<DisplayMessage> {
        self.0.lock().unwrap().clone().unwrap_or_default()
    }
}

impl ChatSurface for LastRevision {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        if let ChatSurfaceEvent::DisplayRevision { delta, .. } = event {
            *self.0.lock().unwrap() = Some(delta.snapshot.materialize());
        }
    }
}

/// The live half: a real `EventHandler` over a real `MessageCache`, projected
/// incrementally exactly as a running chat is.
pub struct LiveChat {
    pub cache: Arc<Mutex<MessageCache>>,
    pub handler: EventHandler,
    pub surface: Arc<LastRevision>,
}

impl LiveChat {
    pub fn new(categories: ToolCategories) -> Self {
        let cache = Arc::new(Mutex::new(MessageCache::new()));
        let handler = mainframe_chat::test_support::presentation_handler(
            cache.clone(),
            || Box::new(mainframe_display::incremental::IncrementalProjector::new()),
            Some(categories),
        );
        let surface = Arc::new(LastRevision::default());
        handler.set_chat_surface(surface.clone());
        Self {
            cache,
            handler,
            surface,
        }
    }

    /// The user message the daemon's send path appends before the CLI sees
    /// it, under the id the send path gives it.
    pub fn send_user(&self, chat_id: &str, text: &str, id: &str) {
        let mut cache = self.cache.lock().unwrap();
        let message = cache.create_transient_message_with_vendor_id(
            chat_id,
            mainframe_types::chat::ChatMessageType::User,
            vec![mainframe_types::chat::MessageContent::Leaf(
                mainframe_types::content::LeafContent::Text {
                    text: text.to_string(),
                    parent_tool_use_id: None,
                },
            )],
            None,
            Some(id.to_string()),
        );
        cache.append(chat_id, message);
    }

    /// The display list a client would be shown now: the last revision the
    /// handler emitted, or a full projection of the cache when none was.
    pub fn display(&self, chat_id: &str, categories: &ToolCategories) -> Vec<DisplayMessage> {
        let last = self.surface.messages();
        if !last.is_empty() {
            return last;
        }
        let raw = self
            .cache
            .lock()
            .unwrap()
            .get(chat_id)
            .cloned()
            .unwrap_or_default();
        mainframe_display::display_pipeline::prepare_messages_for_client(&raw, Some(categories))
    }
}

fn meta_mut(item: &mut EncodedItem) -> &mut Option<Value> {
    match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => meta,
    }
}

const STRUCTURE_ONLY_DROPPED: &[&str] = &["messageMeta", "presentationSources", "streaming"];
const ALWAYS_DROPPED: &[&str] = &["timestamp", "toolCallTiming"];

fn normalize(mut item: EncodedItem, level: Level) -> EncodedItem {
    let ns = meta_mut(&mut item)
        .as_mut()
        .and_then(|meta| meta.get_mut(MAINFRAME_META_NAMESPACE))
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
    item
}

/// The display list split into turns, each turn's containers encoded the way
/// the facade encodes them for a turn-row client (each sub-agent card with its
/// preview, decision 2), normalized to `level`.
pub fn turns(display: &[DisplayMessage], level: Level) -> Vec<Vec<EncodedItem>> {
    let starts = turn_starts(display);
    let containers = encode_containers(display, None);
    let mut out: Vec<Vec<EncodedItem>> = Vec::new();
    for (index, mut items) in containers.into_iter().enumerate() {
        trim_subagent_steps(&mut items);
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
    turns(display, Level::Full)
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
    turns(display, level)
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
