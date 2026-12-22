//! Each Edit/Write result's full before/after file text and its hunks are
//! one allocation each, shared by the raw history, the display projection
//! and the revision log instead of copied into each.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::transcript;

use mainframe_acp::encoder::delta::EncodedDelta;
use mainframe_acp::{EncodedItem, RevisionLog, encode};
use mainframe_display::incremental::IncrementalProjector;
use mainframe_display::{DisplayProjector, ProjectionInput};
use mainframe_types::acp::extensions::StructuredDiff;
use mainframe_types::chat::{ChatMessage, DiffHunk};
use mainframe_types::display::{DisplayContent, DisplayMessage, DisplayNode, ToolCallResult};
use mainframe_types::shared_slice::SharedSlice;
use mainframe_types::shared_str::SharedStr;
use transcript::{appended, load_raw};

/// Address and length of a string's bytes: equal only for one allocation.
fn addr(text: &str) -> (usize, usize) {
    (text.as_ptr() as usize, text.len())
}

/// Every Edit/Write file text in the raw transcript, in order.
fn raw_file_texts(raw: &[ChatMessage]) -> Vec<(usize, usize)> {
    use mainframe_types::chat::{MessageContent, MessageContentNode};
    let mut out = Vec::new();
    for block in raw.iter().flat_map(|message| &message.content) {
        if let MessageContent::Node(MessageContentNode::ToolResult {
            original_file,
            modified_file,
            ..
        }) = block
        {
            out.extend(original_file.as_deref().map(addr));
            out.extend(modified_file.as_deref().map(addr));
        }
    }
    out
}

fn result_texts(result: Option<&ToolCallResult>, out: &mut Vec<(usize, usize)>) {
    if let Some(result) = result {
        out.extend(result.original_file.as_deref().map(addr));
        out.extend(result.modified_file.as_deref().map(addr));
    }
}

fn content_texts(content: &[DisplayContent], out: &mut Vec<(usize, usize)>) {
    for block in content {
        match block {
            DisplayContent::Node(DisplayNode::ToolCall { result, .. }) => {
                result_texts(result.as_ref(), out);
            }
            DisplayContent::Node(DisplayNode::ToolGroup { calls }) => content_texts(calls, out),
            DisplayContent::Node(DisplayNode::TaskGroup { calls, result, .. }) => {
                content_texts(calls, out);
                result_texts(result.as_ref(), out);
            }
            _ => {}
        }
    }
}

/// Every Edit/Write file text in the display projection, in order.
fn display_file_texts(display: &[DisplayMessage]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    for message in display {
        content_texts(&message.content, &mut out);
    }
    out
}

/// Every Edit/Write file text and hunk list in the raw transcript, in order.
fn raw_handles(raw: &[ChatMessage]) -> (Vec<SharedStr>, Vec<SharedSlice<DiffHunk>>) {
    use mainframe_types::chat::{MessageContent, MessageContentNode};
    let (mut texts, mut patches) = (Vec::new(), Vec::new());
    for block in raw.iter().flat_map(|message| &message.content) {
        if let MessageContent::Node(MessageContentNode::ToolResult {
            original_file,
            modified_file,
            structured_patch,
            ..
        }) = block
        {
            texts.extend(original_file.iter().chain(modified_file).cloned());
            patches.extend(structured_patch.iter().cloned());
        }
    }
    (texts, patches)
}

/// Every diff fidelity payload in an encoded item list, in order.
fn encoded_diffs(items: &[EncodedItem]) -> Vec<StructuredDiff> {
    use mainframe_types::acp::diff_meta::DiffMeta;
    use mainframe_types::acp::tool_call::{Diff, ToolCallContent};
    let mut out = Vec::new();
    for item in items {
        if let EncodedItem::ToolCall { content, .. } = item {
            for entry in content {
                if let ToolCallContent::Diff(Diff {
                    meta: Some(DiffMeta::Fidelity(diff)),
                    ..
                }) = entry
                {
                    out.push(diff.clone());
                }
            }
        }
    }
    out
}

/// One allocation per file text and per hunk list, shared by the raw
/// history, the projector's single container copy and the revision log's
/// encoded item.
#[tokio::test]
async fn edit_file_text_is_held_once_across_raw_history_projection_and_revision_log() {
    let raw = load_raw().await;
    let parsed = raw_file_texts(&raw);
    assert_eq!(
        parsed.len(),
        6,
        "Edit: before and after; MultiEdit: before; Write update: before and after; Write create: after"
    );
    let (texts, patches) = raw_handles(&raw);
    assert_eq!(patches.len(), 4, "one hunk list per result");
    // Each has its own allocation, held by the raw message and the handle
    // collected above.
    assert!(texts.iter().all(|text| text.strong_count() == 2));
    assert!(patches.iter().all(|patch| patch.strong_count() == 2));

    let mut projector = IncrementalProjector::new();
    let delta = projector.project(ProjectionInput {
        raw: &raw,
        overlay: None,
        categories: None,
        changes: appended(),
    });
    // The display projection points at the very text the parser read.
    let projected = delta.snapshot.read(display_file_texts);
    assert_eq!(projected, parsed, "the projection copied Edit file text");
    let items = delta.snapshot.read(encode);
    drop(delta);
    let mut log = RevisionLog::new("epoch-edit-sharing".to_string());
    log.record_delta(&EncodedDelta::full(vec![items.clone()]), Vec::new);

    // ... and so do the encoded items' diff payloads.
    let diffs = encoded_diffs(&items);
    assert_eq!(diffs.len(), 4, "one diff entry per result");
    for diff in &diffs {
        assert!(
            patches
                .iter()
                .any(|patch| patch.ptr_eq(&diff.structured_patch))
        );
        for text in diff.original_file.iter().chain(&diff.modified_file) {
            assert!(texts.iter().any(|parsed| parsed.ptr_eq(text)));
        }
    }
    drop((diffs, items));

    // Raw message, projector container, revision-log item, and the handle
    // held here: four holders of one allocation, no copies.
    assert!(texts.iter().all(|text| text.strong_count() == 4));
    assert!(patches.iter().all(|patch| patch.strong_count() == 4));

    // Releasing the projection and the log leaves the raw copy alone.
    drop((projector, log));
    assert!(texts.iter().all(|text| text.strong_count() == 2));
    assert!(patches.iter().all(|patch| patch.strong_count() == 2));
}
