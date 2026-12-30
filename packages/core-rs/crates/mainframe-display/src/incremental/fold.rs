//! Chunked folding: the same per-message grouping decision and
//! the same `convert_grouped_to_display` the full pipeline uses, applied to
//! one raw slice at a time so a partial update touches only the groups it
//! changed. A full rebuild is just this fold called over `0..raw.len()`.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::display::ToolCategories;
use mainframe_types::transcript_presentation::{
    DisplayPresentationSource, PRESENTATION_SOURCES_KEY,
};
use serde_json::Value;

use super::group::FrozenTracker;
use crate::display_helpers::is_internal_user_message;
use crate::display_pipeline::{convert_grouped_to_display, convert_run_to_display};
use crate::message_grouping::{GroupedMessage, GroupingDecision, classify_message};
use crate::presentation_grouping;

/// Re-derive one mergeable group's content fresh from `raw[raw_range]`,
/// applying the global first-wins tool-id dedup against `frozen_tool_ids`.
/// Used both by the main fold (for a freshly created group) and by the
/// nested-patch path (re-converting one settled group in place).
pub(crate) fn fold_merge_group(
    raw: &[ChatMessage],
    raw_range: Range<usize>,
    duration_override: Option<&Value>,
    categories: Option<&ToolCategories>,
    decoders: &dyn crate::ToolResultDecoders,
    results: &super::result_index::ResultIndex<'_>,
    frozen_tool_ids: &FrozenTracker<'_>,
) -> (
    Option<mainframe_types::display::DisplayMessage>,
    Vec<String>,
) {
    let mut local_seen: HashSet<String> = HashSet::new();
    let mut tool_results: HashMap<String, MessageContent> = HashMap::new();
    let mut run: Option<MergedRun> = None;
    // Indices (into the un-deduped merged content) the tool-id dedup keeps —
    // the same list `group_messages`'s dedupe pass hands
    // `presentation_grouping::retain`.
    let mut retained: Vec<usize> = Vec::new();

    let range_end = raw_range.end;
    for idx in raw_range {
        let msg = &raw[idx];
        if msg.r#type == ChatMessageType::User && is_internal_user_message(&msg.content) {
            continue;
        }
        match classify_message(msg, true) {
            GroupingDecision::AttachResult => collect_tool_results(msg, &mut tool_results),
            GroupingDecision::Merge => {
                let offset = run.as_ref().map_or(0, |run| run.base.content.len());
                extend_deduped(
                    &mut retained,
                    offset,
                    &msg.content,
                    frozen_tool_ids,
                    &mut local_seen,
                );
                match &mut run {
                    None => run = Some(MergedRun::start(msg)),
                    Some(run) => run.absorb(msg),
                }
            }
            GroupingDecision::DurationMarker(_) | GroupingDecision::NewGroup => {}
        }
    }

    let Some(run) = run else {
        return (None, Vec::new());
    };
    let (mut base, sources) = run.keep(&retained);
    base.metadata = merge_duration(base.metadata.take(), duration_override);
    for id in &local_seen {
        if let Some(&(index, block)) = results.get(id.as_str())
            && index >= range_end
        {
            tool_results.insert(id.clone(), block.clone());
        }
    }
    let grouped = GroupedMessage { base, tool_results };
    let display = convert_run_to_display(&grouped, sources, categories, decoders);
    (display, local_seen.into_iter().collect())
}

/// The merged message of a run, its presentation sources held apart from the
/// metadata until the run is converted.
struct MergedRun {
    base: ChatMessage,
    /// `None` when the first message's own sources do not read.
    sources: Option<Vec<DisplayPresentationSource>>,
}

impl MergedRun {
    fn start(first: &ChatMessage) -> Self {
        Self {
            base: first.clone(),
            sources: presentation_grouping::read(first),
        }
    }

    fn absorb(&mut self, next: &ChatMessage) {
        presentation_grouping::append_facts(&mut self.base, next);
        let offset = self.base.content.len();
        if let Some(sources) = &mut self.sources
            && let Some(own) = presentation_grouping::read(next)
        {
            sources.extend(own.into_iter().map(|mut source| {
                source.path[0] += offset;
                source
            }));
        }
        self.base.content.extend_from_slice(&next.content);
    }

    /// The run reduced to the `retained` blocks, and the sources they have.
    fn keep(mut self, retained: &[usize]) -> (ChatMessage, Vec<DisplayPresentationSource>) {
        keep_indices(&mut self.base.content, retained);
        let Some(mut sources) = self.sources else {
            return (self.base, Vec::new());
        };
        presentation_grouping::reindex(&mut sources, retained);
        if let Some(meta) = &mut self.base.metadata {
            meta.remove(PRESENTATION_SOURCES_KEY);
        }
        (self.base, sources)
    }
}

fn collect_tool_results(msg: &ChatMessage, tool_results: &mut HashMap<String, MessageContent>) {
    for block in &msg.content {
        if let MessageContent::Node(MessageContentNode::ToolResult { tool_use_id, .. }) = block {
            tool_results.insert(tool_use_id.clone(), block.clone());
        }
    }
}

/// The tool-id dedup for one merged message, recorded as kept indices: a
/// tool_use block whose id a frozen group or an earlier block of this group
/// already claimed is dropped (global first-wins, as in `group_messages`).
/// `offset` is the merged content length before `incoming`, so `retained`
/// indexes the un-deduped merged content that presentation source paths
/// address.
fn extend_deduped(
    retained: &mut Vec<usize>,
    offset: usize,
    incoming: &[MessageContent],
    frozen: &FrozenTracker<'_>,
    local_seen: &mut HashSet<String>,
) {
    for (index, block) in incoming.iter().enumerate() {
        if let MessageContent::Node(MessageContentNode::ToolUse { id, .. }) = block {
            if frozen.contains(id) || local_seen.contains(id) {
                continue;
            }
            local_seen.insert(id.clone());
        }
        retained.push(offset + index);
    }
}

/// Keep only `content[retained[..]]`, in order (`retained` is ascending).
fn keep_indices(content: &mut Vec<MessageContent>, retained: &[usize]) {
    let mut keep = retained.iter().copied().peekable();
    let mut index = 0;
    content.retain(|_| {
        let kept = keep.next_if_eq(&index).is_some();
        index += 1;
        kept
    });
}

/// `meta.insert("turnDurationMs", duration)` onto whatever metadata the
/// group's first message already carried (mirrors `group_messages`'s
/// in-place merge, which never replaces unrelated metadata keys).
fn merge_duration(
    existing: Option<HashMap<String, Value>>,
    duration_override: Option<&Value>,
) -> Option<HashMap<String, Value>> {
    match duration_override {
        None => existing,
        Some(duration) => {
            let mut meta = existing.unwrap_or_default();
            meta.insert("turnDurationMs".to_string(), duration.clone());
            Some(meta)
        }
    }
}

/// Convert a single non-mergeable raw message (User/System-non-duration/
/// Error/Permission/orphan ToolResult) into its own group's display, with no
/// merge and no tool-id dedup concerns (these types never carry tool_use
/// blocks in practice).
pub(crate) fn convert_single_message(
    msg: &ChatMessage,
    categories: Option<&ToolCategories>,
    decoders: &dyn crate::ToolResultDecoders,
) -> Option<mainframe_types::display::DisplayMessage> {
    let mut base = msg.clone();
    presentation_grouping::initialize(&mut base);
    let grouped = GroupedMessage {
        base,
        tool_results: HashMap::new(),
    };
    convert_grouped_to_display(&grouped, categories, decoders)
}
