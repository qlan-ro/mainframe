use super::*;
use mainframe_types::compaction::{CompactionMetadata, LIVE_COMPACTION_ID_KEY};

pub(crate) fn item_id(metadata: &CompactionMetadata) -> &str {
    metadata
        .vendor_id
        .as_deref()
        .unwrap_or(&metadata.request_id)
}

pub(super) fn idle_marker(
    metadata: &CompactionMetadata,
    container: &Container<'_>,
    out: &mut Vec<EncodedItem>,
) {
    let id = item_id(metadata).to_owned();
    out.push(EncodedItem::Message {
        id: id.clone(),
        role: ItemRole::Agent,
        content: Vec::new(),
        meta: wrap_meta(ItemMeta {
            container_id: Some(id),
            kind: Some(ItemContainerKind::System),
            is_compacted: Some(true),
            compaction: Some(metadata.clone()),
            actionable: Some(false),
            message_meta: None,
            ..container.base_meta()
        }),
    });
}

/// The live compaction a boundary marker completes, when the chat reported its start.
pub(super) fn live_marker_id<'a>(container: &Container<'a>) -> Option<&'a str> {
    container
        .message_meta?
        .get(LIVE_COMPACTION_ID_KEY)?
        .as_str()
}

/// A boundary marker under its live compaction's ID, so the completed entity is
/// the one the in-progress frames created.
pub(super) fn live_marker(id: &str, container: &Container<'_>, out: &mut Vec<EncodedItem>) {
    out.push(EncodedItem::Message {
        id: id.to_owned(),
        role: ItemRole::Agent,
        content: Vec::new(),
        meta: wrap_meta(ItemMeta {
            kind: Some(ItemContainerKind::System),
            is_compacted: Some(true),
            message_meta: None,
            ..container.base_meta()
        }),
    });
}
