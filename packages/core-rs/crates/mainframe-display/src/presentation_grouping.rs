use mainframe_types::chat::{ChatMessage, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;
use mainframe_types::transcript_presentation::*;
use serde::Deserialize as _;
use serde_json::Value;
use std::collections::HashMap;

pub(super) fn sources(meta: Option<&HashMap<String, Value>>) -> Option<DisplayPresentationSources> {
    DisplayPresentationSources::from_value(meta?.get(PRESENTATION_SOURCES_KEY)?)
}

pub(super) fn initialize(message: &mut ChatMessage) {
    let Some(own) = own_sources(message) else {
        return;
    };
    let meta = message.metadata.get_or_insert_default();
    let mut entries = sources(Some(meta))
        .map(|existing| existing.sources)
        .unwrap_or_default();
    entries.extend(own);
    store(meta, entries);
}

/// The sources [`initialize`] would leave on `message`, without writing them
/// to its metadata. `None` when they would not read back.
pub(super) fn read(message: &ChatMessage) -> Option<Vec<DisplayPresentationSource>> {
    let meta = message.metadata.as_ref();
    let existing = match meta.and_then(|meta| meta.get(PRESENTATION_SOURCES_KEY)) {
        None => Some(Vec::new()),
        Some(_) => sources(meta).map(|existing| existing.sources),
    };
    let Some(own) = own_sources(message) else {
        return existing;
    };
    let mut entries = existing.unwrap_or_default();
    entries.extend(own);
    entries
        .iter()
        .all(|source| source.identity.is_valid())
        .then_some(entries)
}

/// One source per block the message's own presentation covers; `None` when it
/// has no valid one.
fn own_sources(message: &ChatMessage) -> Option<Vec<DisplayPresentationSource>> {
    let meta = message.metadata.as_ref()?;
    let presentation =
        TranscriptPresentation::deserialize(meta.get(PRESENTATION_CONTEXT_KEY)?).ok()?;
    if !presentation.is_valid() {
        return None;
    }
    let streaming = meta
        .get("presentationStreaming")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let sources = message
        .content
        .iter()
        .enumerate()
        .filter(|(_, block)| matches_parent(block, presentation.parent_tool_use_id.as_deref()))
        .map(|(index, _)| DisplayPresentationSource {
            identity: PresentationSourceIdentity {
                source_message_id: message.id.clone(),
                user_record: None,
                source_block_index: index,
                presentation: presentation.clone(),
                streaming: Some(streaming),
            },
            path: vec![index],
        })
        .collect();
    Some(sources)
}

pub(super) fn store(meta: &mut HashMap<String, Value>, sources: Vec<DisplayPresentationSource>) {
    if sources.is_empty() {
        meta.remove(PRESENTATION_SOURCES_KEY);
        return;
    }
    if let Ok(value) = serde_json::to_value(DisplayPresentationSources {
        version: 1,
        sources,
    }) {
        meta.insert(PRESENTATION_SOURCES_KEY.into(), value);
    }
}

/// The work notifications said ended (`endedTasks`), of both messages, once
/// per call: a notification that came while the turn ran stamps only the
/// replies after it.
fn merge_ended_tasks(previous: &mut ChatMessage, next: &ChatMessage) {
    let Some(Value::Array(ended)) = next.metadata.as_ref().and_then(|m| m.get(ENDED_TASKS_KEY))
    else {
        return;
    };
    let value = previous
        .metadata
        .get_or_insert_default()
        .entry(ENDED_TASKS_KEY.into())
        .or_insert_with(|| Value::Array(Vec::new()));
    let Some(kept) = value.as_array_mut() else {
        return;
    };
    for end in ended {
        if !kept.iter().any(|seen| seen.get("call") == end.get("call")) {
            kept.push(end.clone());
        }
    }
}

/// What a merged run keeps of `next`'s metadata, its sources aside.
pub(super) fn append_facts(previous: &mut ChatMessage, next: &ChatMessage) {
    if let Some(meta) = &next.metadata {
        for key in [TURN_GROUP_KEY, HIDDEN_PROMPT_EVENT_KEY] {
            if let Some(value) = meta.get(key) {
                previous
                    .metadata
                    .get_or_insert_default()
                    .entry(key.into())
                    .or_insert_with(|| value.clone());
            }
        }
    }
    merge_subagent_facts(previous, next);
    merge_ended_tasks(previous, next);
}

pub(super) fn append(previous: &mut ChatMessage, next: &ChatMessage) {
    append_facts(previous, next);
    let Some(mut next_sources) = sources(next.metadata.as_ref()) else {
        return;
    };
    for source in &mut next_sources.sources {
        source.path[0] += previous.content.len();
    }
    let value = previous
        .metadata
        .get_or_insert_default()
        .entry(PRESENTATION_SOURCES_KEY.into())
        .or_insert_with(|| serde_json::json!({"version":1,"sources":[]}));
    if let Some(entries) = value.get_mut("sources").and_then(Value::as_array_mut) {
        entries.extend(
            next_sources
                .sources
                .into_iter()
                .filter_map(|s| serde_json::to_value(s).ok()),
        );
    }
}

fn merge_subagent_facts(previous: &mut ChatMessage, next: &ChatMessage) {
    let Some(facts) = next
        .metadata
        .as_ref()
        .and_then(|meta| meta.get("subagentFacts"))
        .and_then(Value::as_object)
    else {
        return;
    };
    let target = previous
        .metadata
        .get_or_insert_default()
        .entry("subagentFacts".into())
        .or_insert_with(|| serde_json::json!({}));
    if let Some(target) = target.as_object_mut() {
        target.extend(facts.clone());
    }
}

pub(super) fn retain(message: &mut ChatMessage, retained: &[usize]) {
    let Some(mut source) = sources(message.metadata.as_ref()) else {
        return;
    };
    reindex(&mut source.sources, retained);
    store(message.metadata.get_or_insert_default(), source.sources);
}

/// Follow the blocks a dedupe kept (`retained`, ascending) to their new places.
pub(super) fn reindex(sources: &mut Vec<DisplayPresentationSource>, retained: &[usize]) {
    sources.retain_mut(|source| match retained.binary_search(&source.path[0]) {
        Ok(index) => {
            source.path[0] = index;
            true
        }
        Err(_) => false,
    });
}

fn matches_parent(block: &MessageContent, expected: Option<&str>) -> bool {
    let parent = match block {
        MessageContent::Leaf(
            LeafContent::Text {
                parent_tool_use_id, ..
            }
            | LeafContent::Thinking {
                parent_tool_use_id, ..
            }
            | LeafContent::Image {
                parent_tool_use_id, ..
            },
        ) => parent_tool_use_id,
        MessageContent::Node(MessageContentNode::ToolUse {
            parent_tool_use_id, ..
        }) => parent_tool_use_id,
        _ => return false,
    };
    parent.as_deref().filter(|s| !s.is_empty()) == expected
}
