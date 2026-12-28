use std::collections::HashSet;

use mainframe_types::chat::{ChatMessage, ChatMessageType};
use mainframe_types::display::{
    DisplayMessage, DisplayMessageType, ToolCategories, has_attachment_evidence,
};
use mainframe_types::transcript_presentation::DisplayPresentationSource;

use super::display_helpers::{apply_tool_grouping, convert_user_content, is_internal_user_message};
use super::message_grouping::{GroupedMessage, group_messages};
use super::task_subject_backfill::{SubjectScope, backfill_in_place};

/// Pipeline steps:
/// 1. Filter internal user messages (mainframe commands, skill markers)
/// 2. Group consecutive assistant/tool_use turns, attach tool_results
/// 3. Handle turnDurationMs system markers
/// 4. Convert each grouped message to DisplayMessage
/// 5. Apply tool grouping when categories are provided
pub fn prepare_messages_for_client(
    messages: &[ChatMessage],
    categories: Option<&ToolCategories>,
) -> Vec<DisplayMessage> {
    prepare_messages_with_decoders(messages, categories, &crate::decoders::MainframeDecoders)
}

pub fn prepare_messages_with_decoders(
    messages: &[ChatMessage],
    categories: Option<&ToolCategories>,
    decoders: &dyn crate::ToolResultDecoders,
) -> Vec<DisplayMessage> {
    decoders.prepare(messages, Some(0));
    if messages.is_empty() {
        return Vec::new();
    }

    // Step 1: Filter internal user messages
    let filtered: Vec<ChatMessage> = messages
        .iter()
        .filter(|msg| {
            !(msg.r#type == ChatMessageType::User && is_internal_user_message(&msg.content))
        })
        .cloned()
        .collect();

    // Steps 2–3: Group consecutive assistant turns, attach tool_results,
    // handle turnDurationMs (all handled by group_messages)
    let grouped = group_messages(filtered);

    // Steps 4–5: Convert to DisplayMessage, deduplicating by id. The CLI can reuse
    // UUIDs (e.g. compact_boundary entries), which crashes assistant-ui's
    // MessageRepository on duplicate ids.
    let mut result: Vec<DisplayMessage> = Vec::new();
    let mut seen_ids: HashSet<String> = HashSet::new();

    for g_msg in grouped {
        let Some(display) = convert_grouped_to_display(&g_msg, categories, decoders) else {
            continue;
        };
        if seen_ids.insert(display.id.clone()) {
            result.push(display);
        }
    }

    // Cross-message pass: name TaskUpdate items whose TaskCreate lives in an
    // earlier grouped message (the CLI's update events carry no subject).
    backfill_in_place(&mut result, &mut SubjectScope::new());
    crate::tool_call_timing::apply_tool_call_timing(messages, &mut result);
    result
}

/// The incremental projector calls this per group too, so a patched or
/// refolded group converts exactly as the full pipeline converts it.
pub(crate) fn convert_grouped_to_display(
    msg: &GroupedMessage,
    categories: Option<&ToolCategories>,
    decoders: &dyn crate::ToolResultDecoders,
) -> Option<DisplayMessage> {
    let selected = decoders.for_message(&msg.base);
    let decoders = selected.as_deref().unwrap_or(decoders);

    match msg.base.r#type {
        ChatMessageType::Assistant | ChatMessageType::ToolUse => {
            let sources = super::presentation_grouping::sources(msg.base.metadata.as_ref())
                .map(|read| read.sources)
                .unwrap_or_default();
            convert_assistant_message(msg, sources, categories, decoders)
        }

        ChatMessageType::User => {
            let (display_content, extra_meta) = convert_user_content(&msg.base.content, decoders);
            // Suppress user messages whose entire content was stripped to nothing
            // (bare <command-name> CLI echoes with no visible text/images/results),
            // unless attachment evidence in metadata proves this was a real,
            // attachment-only send rather than internal CLI plumbing.
            if display_content.is_empty()
                && extra_meta.is_empty()
                && !has_attachment_evidence(msg.base.metadata.as_ref())
            {
                return None;
            }
            let mut metadata = msg.base.metadata.clone().unwrap_or_default();
            metadata.extend(extra_meta);
            Some(DisplayMessage {
                id: msg.base.id.clone(),
                chat_id: msg.base.chat_id.clone(),
                r#type: DisplayMessageType::User,
                content: display_content,
                timestamp: msg.base.timestamp.clone(),
                metadata: (!metadata.is_empty()).then_some(metadata),
            })
        }

        ChatMessageType::Error
            if msg
                .base
                .metadata
                .as_ref()
                .and_then(|meta| meta.get("duplicateProviderError"))
                == Some(&serde_json::Value::Bool(true)) =>
        {
            None
        }

        ChatMessageType::System | ChatMessageType::Error | ChatMessageType::Permission => {
            Some(super::display_pipeline_markers::convert_marker(msg))
        }

        // Orphan tool_result without a preceding assistant/tool_use — suppress.
        ChatMessageType::ToolResult => None,
    }
}

/// [`convert_grouped_to_display`] for a merged assistant run whose sources
/// were never written to its metadata.
pub(crate) fn convert_run_to_display(
    msg: &GroupedMessage,
    sources: Vec<DisplayPresentationSource>,
    categories: Option<&ToolCategories>,
    decoders: &dyn crate::ToolResultDecoders,
) -> Option<DisplayMessage> {
    let selected = decoders.for_message(&msg.base);
    convert_assistant_message(
        msg,
        sources,
        categories,
        selected.as_deref().unwrap_or(decoders),
    )
}

fn convert_assistant_message(
    msg: &GroupedMessage,
    raw_sources: Vec<DisplayPresentationSource>,
    categories: Option<&ToolCategories>,
    decoders: &dyn crate::ToolResultDecoders,
) -> Option<DisplayMessage> {
    let (mut content, mut sources) = super::display_assistant::convert_assistant_with_sources(
        msg,
        &raw_sources,
        categories,
        decoders,
    );
    if let Some(cats) = categories {
        let grouped = apply_tool_grouping(&content, cats);
        sources = super::presentation_display::regroup(&content, &grouped, sources);
        content = grouped;
    }
    let mut metadata = msg.base.metadata.clone();
    if sources.is_empty() {
        sources = raw_sources;
    }
    if !sources.is_empty() {
        super::presentation_grouping::store(metadata.get_or_insert_default(), sources);
    }
    Some(DisplayMessage {
        id: msg.base.id.clone(),
        chat_id: msg.base.chat_id.clone(),
        r#type: DisplayMessageType::Assistant,
        content,
        timestamp: msg.base.timestamp.clone(),
        metadata,
    })
}

#[cfg(test)]
#[path = "display_pipeline_tests.rs"]
mod tests;
#[cfg(test)]
mod tool_timing_tests;
