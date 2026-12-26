use super::*;
use mainframe_types::message_markers::TIME_UNKNOWN_KEY;
use mainframe_types::transcript_presentation::*;

pub(super) type SourceMap = HashMap<Vec<usize>, Option<PresentationSourceIdentity>>;

pub(super) fn read_sources(message: &DisplayMessage) -> SourceMap {
    let sources = message
        .metadata
        .as_ref()
        .and_then(|m| m.get(PRESENTATION_SOURCES_KEY))
        .and_then(DisplayPresentationSources::from_value)
        .map(|s| s.sources)
        .unwrap_or_default();
    let mut map = SourceMap::new();
    for source in sources {
        map.entry(source.path)
            .and_modify(|entry| *entry = None)
            .or_insert(Some(source.identity));
    }
    map
}

pub(super) fn legacy_meta(meta: Option<&HashMap<String, Value>>) -> Option<HashMap<String, Value>> {
    meta.map(|m| {
        m.iter()
            .filter(|(key, _)| {
                !matches!(
                    key.as_str(),
                    PRESENTATION_SOURCES_KEY
                        | PRESENTATION_CONTEXT_KEY
                        | TIME_UNKNOWN_KEY
                        | "presentationStreaming"
                )
            })
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect()
    })
    .filter(|m: &HashMap<String, Value>| !m.is_empty() || meta.is_some_and(HashMap::is_empty))
}

pub(super) fn source(container: &Container<'_>) -> Option<PresentationSourceIdentity> {
    container
        .presentation_sources
        .get(&container.path)
        .and_then(Clone::clone)
        .filter(|identity| {
            identity.presentation.parent_tool_use_id.as_deref() == container.parent_tool_call_id
        })
}

pub(super) fn whole(container: &Container<'_>) -> Option<PresentationSources> {
    source(container)
        .filter(|source| source.user_record.is_none())
        .map(|identity| PresentationSources {
            version: 1,
            sources: vec![PresentationSource {
                identity,
                target: PresentationTarget::Block {
                    content_block_index: 0,
                },
            }],
        })
}

pub(super) fn push_leaf(accum: &mut accum::Accum, leaf: &LeafContent, container: &Container<'_>) {
    let Some(identity) = source(container).filter(|source| source.user_record.is_none()) else {
        return;
    };
    let target = match leaf {
        LeafContent::Text { text, .. } | LeafContent::Thinking { thinking: text, .. } => {
            let (index, start) = match accum.blocks.last() {
                Some(ContentBlock::Text { text, .. }) => (accum.blocks.len() - 1, utf16_len(text)),
                _ => (accum.blocks.len(), 0),
            };
            PresentationTarget::Text {
                content_block_index: index,
                start_utf16: start,
                end_utf16: start + utf16_len(text),
            }
        }
        LeafContent::Image { .. } | LeafContent::ResourceLink { .. } => PresentationTarget::Block {
            content_block_index: accum.blocks.len(),
        },
        _ => return,
    };
    accum
        .presentation_sources
        .push(PresentationSource { identity, target });
}

pub(super) fn encode_child_records(
    mut calls: &[DisplayContent],
    child: &Container<'_>,
    role: ItemRole,
    out: &mut Vec<EncodedItem>,
) {
    let mut offset = 0;
    while !calls.is_empty() {
        let record_at = |index| {
            let mut address = child.clone();
            address.path.push(offset + index);
            source(&address)
                .and_then(|source| Some((source.source_message_id, source.user_record?)))
        };
        let record = record_at(0);
        let len = (1..calls.len())
            .find(|index| record_at(*index) != record)
            .unwrap_or(calls.len());
        let mut container = child.clone();
        if let Some((id, _)) = &record {
            container.id = id;
        }
        let role = if record.as_ref().is_some_and(|(_, user)| *user) {
            ItemRole::User
        } else {
            role
        };
        super::content::encode_content_at(&calls[..len], &container, role, out, None, offset);
        calls = &calls[len..];
        offset += len;
    }
}
