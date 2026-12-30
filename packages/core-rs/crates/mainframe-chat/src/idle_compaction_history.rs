use std::sync::Arc;

use crate::chat_manager::ChatShared;
use crate::message_cache::SharedHistory;
use mainframe_types::sync::LockExt as _;
use mainframe_types::{
    chat::{ChatMessage, MessageContent, MessageContentNode},
    compaction::{CompactionMetadata, NativeCompactionRequest},
};

impl ChatShared {
    pub(crate) fn merge_idle_history(
        &self,
        chat_id: &str,
        history: impl Into<SharedHistory>,
    ) -> Result<SharedHistory, mainframe_adapter_api::AdapterError> {
        let mut history = self.merge_idle_provenance(chat_id, history)?;
        self.restore_held_queue(chat_id, &mut history)?;
        Ok(history)
    }

    /// Restores the queue's pause and rows, and appends the prompts it still
    /// holds to a history read in full.
    pub(crate) fn restore_held_queue(
        &self,
        chat_id: &str,
        history: &mut SharedHistory,
    ) -> Result<(), mainframe_adapter_api::AdapterError> {
        self.restore_queue_pause(chat_id)?;
        self.reconcile_idle_queue(chat_id, history)
    }

    /// The idle-compaction records and markers folded into `history`, with no
    /// effect on the queue: the part of the merge a read-only view can share.
    pub(crate) fn merge_idle_provenance(
        &self,
        chat_id: &str,
        history: impl Into<SharedHistory>,
    ) -> Result<SharedHistory, mainframe_adapter_api::AdapterError> {
        self.merge_idle_provenance_in(chat_id, history.into(), false)
    }

    /// As [`Self::merge_idle_provenance`] for the newest part of a history
    /// (`older`: turns before it exist). A marker the full list would settle
    /// before the page is left out: one whose transcript boundary lies before
    /// the page (the full merge renames that boundary to the marker's id, so
    /// no marker is inserted), and one stamped before the page's first message.
    pub(crate) fn merge_idle_window(
        &self,
        chat_id: &str,
        history: SharedHistory,
        older: bool,
    ) -> Result<SharedHistory, mainframe_adapter_api::AdapterError> {
        self.merge_idle_provenance_in(chat_id, history, older)
    }

    fn merge_idle_provenance_in(
        &self,
        chat_id: &str,
        mut history: SharedHistory,
        older: bool,
    ) -> Result<SharedHistory, mainframe_adapter_api::AdapterError> {
        let commands = self.deps.idle_commands(chat_id).map_err(|_| {
            mainframe_adapter_api::AdapterError::Message(
                "Idle history provenance unavailable".into(),
            )
        })?;
        let metadata = self.deps.idle_provenance(chat_id).map_err(|_| {
            mainframe_adapter_api::AdapterError::Message(
                "Idle history provenance unavailable".into(),
            )
        })?;
        if !commands.is_empty() || !metadata.is_empty() {
            merge(Arc::make_mut(&mut history), &commands, &metadata);
        }
        let first = history.first().map(|m| m.timestamp.clone());
        for marker in self.deps.idle_markers(chat_id).map_err(|_| {
            mainframe_adapter_api::AdapterError::Message("Idle markers unavailable".into())
        })? {
            if history.iter().any(|m| m.id == marker.id) {
                continue;
            }
            let before_page = older
                && (first
                    .as_ref()
                    .is_some_and(|first| marker.timestamp < *first)
                    || metadata
                        .iter()
                        .any(|m| m.request_id == marker.id && m.vendor_id.is_some()));
            if before_page {
                continue;
            }
            let index = history
                .iter()
                .position(|m| m.timestamp > marker.timestamp)
                .unwrap_or(history.len());
            Arc::make_mut(&mut history).insert(index, marker);
        }
        Ok(history)
    }

    /// What `merge_idle_history` would show after a restart, without touching
    /// the live queue: held prompts the transcript does not yet contain are
    /// appended, and nothing is acknowledged, paused or re-queued.
    pub(crate) fn preview_idle_history(
        &self,
        chat_id: &str,
        history: impl Into<SharedHistory>,
    ) -> Result<SharedHistory, mainframe_adapter_api::AdapterError> {
        let mut history = self.merge_idle_provenance(chat_id, history)?;
        self.preview_held_queue(chat_id, &mut history)?;
        Ok(history)
    }

    /// The prompts [`Self::restore_held_queue`] would append, and nothing else.
    pub(crate) fn preview_held_queue(
        &self,
        chat_id: &str,
        history: &mut SharedHistory,
    ) -> Result<(), mainframe_adapter_api::AdapterError> {
        for input in self.deps.idle_queue_list(chat_id).map_err(|_| {
            mainframe_adapter_api::AdapterError::Message("Queued history unavailable".into())
        })? {
            if !history
                .iter()
                .any(|m| m.id == input.message.id || input.matches_provider_message(m))
            {
                Arc::make_mut(history).push(input.message);
            }
        }
        Ok(())
    }

    fn reconcile_idle_queue(
        &self,
        chat_id: &str,
        history: &mut SharedHistory,
    ) -> Result<(), mainframe_adapter_api::AdapterError> {
        let restoring = self.queued_for_chat(chat_id).is_empty();
        let mut first = true;
        for input in self.deps.idle_queue_list(chat_id).map_err(|_| {
            mainframe_adapter_api::AdapterError::Message("Queued history unavailable".into())
        })? {
            if history
                .iter()
                .any(|m| m.id == input.message.id || input.matches_provider_message(m))
            {
                self.deps
                    .idle_queue_remove(chat_id, &input.uuid)
                    .map_err(|_| {
                        mainframe_adapter_api::AdapterError::Message(
                            "Queue acknowledgement persistence failed".into(),
                        )
                    })?;
                self.queued_contexts.forget(chat_id, &input.uuid);
                self.handle_queued_processed(chat_id, &input.uuid);
                continue;
            }
            if input.task_result_title().is_some() {
                Arc::make_mut(history).push(input.message);
                continue;
            }
            if !input.parked {
                if restoring
                    && (first || input.steered)
                    && input.delivery == mainframe_db::idle_compaction_queue::DeliveryState::Pending
                {
                    self.pause_maintenance_queue(chat_id, "Session ended");
                }
                first = false;
            }
            let restored = self.restored_ref(chat_id, &input);
            let mut refs = self.queued_refs.lock_recover();
            if !refs.iter().any(|r| r.uuid == input.uuid) {
                refs.push(restored);
            }
            Arc::make_mut(history).push(input.message);
        }
        Ok(())
    }
}

pub(crate) fn merge(
    history: &mut Vec<ChatMessage>,
    commands: &[NativeCompactionRequest],
    metadata: &[CompactionMetadata],
) {
    history.retain(|message| {
        !commands
            .iter()
            .any(|request| internal_id(&message.id, &request.command_uuid))
    });
    for data in metadata {
        let existing = history
            .iter_mut()
            .find(|m| m.id == data.request_id || data.vendor_id.as_ref() == Some(&m.id));
        if let Some(message) = existing {
            message.id = data.request_id.clone();
            for content in &mut message.content {
                if let MessageContent::Node(MessageContentNode::Compaction { compaction, .. }) =
                    content
                {
                    *compaction = Some(data.clone());
                }
            }
        }
    }
}

fn internal_id(id: &str, uuid: &str) -> bool {
    id == uuid
        || id == format!("unknown-cmd-user-{uuid}")
        || id == format!("unknown-cmd-err-{uuid}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::message_cache::MessageCache;
    use mainframe_display::incremental::IncrementalProjector;
    use mainframe_types::{acp::extensions::HistoryPageParams, content::LeafContent};
    use mainframe_types::{chat::ChatMessageType, compaction::CompactionOrigin};

    fn message(id: &str, r#type: ChatMessageType, content: MessageContent) -> ChatMessage {
        ChatMessage {
            id: id.into(),
            chat_id: "c".into(),
            r#type,
            content: vec![content],
            timestamp: String::new(),
            metadata: None,
        }
    }

    fn prompt(id: &str) -> ChatMessage {
        let text = LeafContent::Text {
            text: id.into(),
            parent_tool_use_id: None,
        };
        message(id, ChatMessageType::User, MessageContent::Leaf(text))
    }

    fn boundary(id: &str, compaction: Option<CompactionMetadata>) -> ChatMessage {
        let node = MessageContentNode::Compaction {
            compaction,
            parent_tool_use_id: None,
        };
        message(id, ChatMessageType::System, MessageContent::Node(node))
    }

    #[test]
    fn a_reload_hides_the_recorded_command_and_gives_its_boundary_the_request_id() {
        let request = NativeCompactionRequest {
            id: "request".into(),
            session_generation: "session".into(),
            command_uuid: "internal".into(),
            origin: CompactionOrigin::Idle,
        };
        let metadata = request.metadata(Some("boundary"));
        let mut history = vec![
            prompt("internal"),
            prompt("unknown-cmd-user-internal"),
            prompt("unknown-cmd-err-internal"),
            prompt("real-user-compact"),
            boundary("boundary", None),
            boundary("manual-boundary", None),
        ];
        merge(&mut history, &[request], std::slice::from_ref(&metadata));
        assert_eq!(
            history,
            [
                prompt("real-user-compact"),
                boundary("request", Some(metadata)),
                boundary("manual-boundary", None),
            ]
        );

        let display = MessageCache::new().display_snapshot("c", &history, None, None, || {
            Box::new(IncrementalProjector::new())
        });
        let page = mainframe_acp::history_page::prepare(
            &display,
            &HistoryPageParams {
                session_id: "c".into(),
                before: "boundary".into(),
                turns: Some(1),
                items: None,
                containers: None,
                until_item_id: None,
            },
            Default::default(),
        );
        assert_ne!(page.result.stale, Some(true), "the old id still pages");
        assert_eq!(page.containers.len(), 1);
    }
}
