use super::*;
use mainframe_types::compaction::CompactionMetadata;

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
