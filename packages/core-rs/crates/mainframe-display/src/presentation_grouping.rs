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
    let Some(meta) = message.metadata.as_mut() else {
        return;
    };
    let Some(value) = meta.get(PRESENTATION_CONTEXT_KEY) else {
        return;
    };
    let Ok(presentation) = TranscriptPresentation::deserialize(value) else {
        return;
    };
    if !presentation.is_valid() {
        return;
    }
    let streaming = meta
        .get("presentationStreaming")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let mut entries = sources(Some(meta))
        .map(|existing| existing.sources)
        .unwrap_or_default();
    entries.extend(
        message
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
            }),
    );
    store(meta, entries);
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

pub(super) fn append(previous: &mut ChatMessage, next: &ChatMessage) {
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
    let indices: HashMap<_, _> = retained
        .iter()
        .enumerate()
        .map(|(new, old)| (*old, new))
        .collect();
    source.sources.retain_mut(|s| {
        if let Some(index) = indices.get(&s.path[0]).copied() {
            s.path[0] = index;
            true
        } else {
            false
        }
    });
    store(message.metadata.get_or_insert_default(), source.sources);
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
