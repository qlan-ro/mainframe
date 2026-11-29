use std::sync::Arc;

use mainframe_types::chat::MessageContentNode;
use mainframe_types::tool_call_timing::MAX_EPOCH_MS;

use super::*;

impl Default for MessageCache {
    fn default() -> Self {
        Self::with_clock(Arc::new(|| {
            mainframe_types::time::now_ms().clamp(0, MAX_EPOCH_MS as i64) as u64
        }))
    }
}

impl MessageCache {
    pub fn with_clock(now_epoch_ms: Arc<dyn Fn() -> u64 + Send + Sync>) -> Self {
        Self {
            cache: HashMap::new(),
            generations: HashMap::new(),
            next_generation: 0,
            order: Vec::new(),
            pinned: HashSet::new(),
            tool_timings: HashMap::new(),
            projections: HashMap::new(),
            release: Default::default(),
            now_epoch_ms,
        }
    }

    pub(crate) fn append_live(&mut self, chat_id: &str, session: &str, message: ChatMessage) {
        let now = (self.now_epoch_ms)().min(MAX_EPOCH_MS);
        let store = self.tool_timings.entry(chat_id.to_owned()).or_default();
        store.observe(session, &message.content, now);
        self.track_key(chat_id);
        let messages = self.cache.entry(chat_id.to_owned()).or_default();
        messages.push(message);
        let changed = self.tool_timings[chat_id].apply(messages);
        self.record_change(chat_id, mainframe_display::RawChange::Appended);
        for (id, timing) in changed {
            self.record_change(chat_id, mainframe_display::RawChange::Timing(id, timing));
        }
        self.evict_if_needed();
    }

    pub(crate) fn append_nested_live(
        &mut self,
        chat_id: &str,
        session: &str,
        parent: &str,
        blocks: Vec<MessageContent>,
        record: Option<(&str, bool)>,
    ) -> bool {
        let Some(messages) = self.cache.get_mut(chat_id) else {
            return false;
        };
        let Some(index) = messages.iter().rposition(|m| {
            m.r#type == ChatMessageType::Assistant && m.content.iter().any(|b| {
                matches!(b, MessageContent::Node(MessageContentNode::ToolUse { id, .. }) if id == parent)
            })
        }) else { return false; };
        let message = &mut messages[index];
        if let Some((uuid, is_user)) = record
            && !record_child_sources(message, parent, uuid, is_user, blocks.len())
        {
            return true;
        }
        let now = (self.now_epoch_ms)().min(MAX_EPOCH_MS);
        let store = self.tool_timings.entry(chat_id.to_owned()).or_default();
        store.observe(session, &blocks, now);
        message.content.extend(blocks);
        let changed = store.apply(messages);
        self.record_change(chat_id, mainframe_display::RawChange::Nested(index));
        for (id, timing) in changed {
            self.record_change(chat_id, mainframe_display::RawChange::Timing(id, timing));
        }
        true
    }

    pub(crate) fn finish_tool_calls(&mut self, chat_id: &str, session: &str) -> bool {
        let Some(store) = self.tool_timings.get_mut(chat_id) else {
            return false;
        };
        let now = (self.now_epoch_ms)().min(MAX_EPOCH_MS);
        let changed = store.finish_session(session, now);
        let timing_changes = self
            .cache
            .get_mut(chat_id)
            .map(|messages| store.apply(messages));
        if let Some(timing_changes) = timing_changes {
            for (id, timing) in timing_changes {
                self.record_change(chat_id, mainframe_display::RawChange::Timing(id, timing));
            }
        }
        changed
    }
}

fn record_child_sources(
    message: &mut ChatMessage,
    parent: &str,
    uuid: &str,
    is_user: bool,
    count: usize,
) -> bool {
    use mainframe_types::transcript_presentation::*;
    let value = message
        .metadata
        .get_or_insert_default()
        .entry(PRESENTATION_SOURCES_KEY.into())
        .or_insert_with(|| serde_json::json!({"version":1,"sources":[]}));
    let Some(sources) = value["sources"].as_array_mut() else {
        return true;
    };
    if sources
        .iter()
        .any(|source| source["sourceMessageId"] == uuid)
    {
        return false;
    }
    let presentation = TranscriptPresentation {
        version: 1,
        provider: "claude".into(),
        turn_id: uuid.into(),
        parent_tool_use_id: Some(parent.into()),
        phase: None,
        state: PresentationState::Unknown,
        final_eligible: false,
        timing: None,
    };
    sources.extend((0..count).filter_map(|index| {
        serde_json::to_value(DisplayPresentationSource {
            identity: PresentationSourceIdentity {
                source_message_id: uuid.into(),
                user_record: Some(is_user),
                source_block_index: index,
                presentation: presentation.clone(),
                streaming: None,
            },
            path: vec![message.content.len() + index],
        })
        .ok()
    }));
    true
}
