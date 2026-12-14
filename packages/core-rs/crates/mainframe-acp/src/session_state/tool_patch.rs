//! The tool-call half of the diff engine: two `EncodedItem::ToolCall`
//! snapshots become one `tool_call_update` patch — omit when unchanged,
//! value when it differs, and `_meta` by top-level key.

use mainframe_types::acp::tool_call::ToolCallUpdate;
use mainframe_types::acp::update::SessionUpdate;

use super::create_patch;
use super::meta_patch::{meta_patch, meta_restated};
use crate::encoder::EncodedItem;

pub(super) fn tool_call_patch(prev: &EncodedItem, new: &EncodedItem) -> SessionUpdate {
    let (
        EncodedItem::ToolCall {
            id,
            title: pt,
            kind: pk,
            status: ps,
            raw_input: pri,
            content: pc,
            meta: pm,
        },
        EncodedItem::ToolCall {
            title: nt,
            kind: nk,
            status: ns,
            raw_input: nri,
            content: nc,
            meta: nm,
            ..
        },
    ) = (prev, new)
    else {
        unreachable!("tool_call_patch is only called for two ToolCall items");
    };

    SessionUpdate::ToolCallUpdate(ToolCallUpdate {
        tool_call_id: id.clone(),
        title: diff_field(pt, nt),
        kind: diff_field(pk, nk),
        status: diff_field(ps, ns),
        content: diff_field(pc, nc),
        locations: None,
        raw_input: diff_field(pri, nri),
        raw_output: None,
        capabilities: None,
        meta: if pc == nc {
            meta_patch(pm, nm)
        } else {
            meta_restated(pm, nm)
        },
    })
}

/// `omit` when unchanged, `value` when it differs — the patch grammar never
/// needs to null a tool-call field here (nothing in the encoder clears one).
fn diff_field<T: Clone + PartialEq>(prev: &T, new: &T) -> Option<Option<T>> {
    if prev == new {
        None
    } else {
        create_patch(Some(new.clone()))
    }
}

#[cfg(test)]
#[path = "tool_patch_tests.rs"]
mod tests;
