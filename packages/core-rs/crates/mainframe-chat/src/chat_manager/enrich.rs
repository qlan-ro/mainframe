use super::*;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};
use mainframe_types::orchestration::OutboxDelivery;
use mainframe_types::sync::LockExt as _;

/// Store answers shared by every chat of one listing.
#[derive(Default)]
pub(crate) struct EnrichCache {
    project_paths: HashMap<String, Option<String>>,
    queued_chats: Option<std::collections::HashSet<String>>,
}

impl ChatShared {
    fn has_pending(&self, chat_id: &str) -> bool {
        self.permissions.lock_recover().has_pending(chat_id)
    }

    pub(crate) fn enrich_cache(&self) -> EnrichCache {
        EnrichCache {
            project_paths: HashMap::new(),
            queued_chats: self.deps.idle_queue_chat_ids().ok().flatten(),
        }
    }

    /// Sets every derived field: display status, background activity, the
    /// directory signals, the side chat's and delegated children's waiting
    /// state, and the agent outbox.
    pub(crate) fn enrich(&self, chat: &mut Chat) {
        self.enrich_with(chat, &mut EnrichCache::default());
    }

    pub(crate) fn enrich_with(&self, chat: &mut Chat, cache: &mut EnrichCache) {
        chat.effective_permission_mode = self.active(&chat.id).and_then(|cell| {
            cell.lock_recover()
                .session
                .as_ref()
                .and_then(|session| session.effective_permission_mode())
        });
        let has_pending = self.has_pending(&chat.id);
        // The side chat's gate shows on its parent.
        let side_chat_waiting = chat.side_chat_id.as_deref().map(|id| self.has_pending(id));
        let live = self.deps.tracker_list_live(&chat.id);
        let project_path = cache
            .project_paths
            .entry(chat.project_id.clone())
            .or_insert_with(|| self.deps.projects_get_path(&chat.project_id))
            .clone();
        enrich_chat(
            chat,
            has_pending,
            &live,
            project_path.as_deref(),
            side_chat_waiting,
        );
        let queued = cache
            .queued_chats
            .as_ref()
            .is_none_or(|ids| ids.contains(&chat.id));
        self.enrich_orchestration(chat, queued);
    }

    /// `delegated_waiting` follows live gates, as `side_chat_waiting` does,
    /// so a permission prompt anywhere in the chat's open task subtree shows
    /// on it the moment it opens. `None` when the chat has no unfinished
    /// delegated tasks.
    fn enrich_orchestration(&self, chat: &mut Chat, queued: bool) {
        let lineage = &mut chat.orchestration;
        lineage.delegated_waiting = (!lineage.active_child_ids.is_empty()).then(|| {
            lineage
                .active_child_ids
                .iter()
                .any(|id| self.has_pending(id))
        });
        let mut outbox = self.orchestration.agent_outbox(&chat.id);
        if queued && let Ok(queue) = self.deps.idle_queue_list(&chat.id) {
            outbox.extend(queue.into_iter().filter_map(|input| {
                let title = input.task_result_title()?.to_owned();
                Some(mainframe_types::orchestration::AgentOutboxEntry {
                    delivery: self.task_result_delivery(&chat.id, &input),
                    entry_id: input.uuid,
                    from_chat_id: String::new(),
                    preview: title,
                    system_originated: true,
                })
            }));
        }
        lineage.agent_outbox = (!outbox.is_empty()).then_some(outbox);
    }

    fn task_result_delivery(&self, chat_id: &str, input: &QueuedInput) -> Option<OutboxDelivery> {
        match input.delivery {
            DeliveryState::Pending if !self.queue_input_paused(chat_id, true) => None,
            DeliveryState::Unconfirmed if self.awaiting_queue_echo(chat_id, input) => {
                Some(OutboxDelivery::Delivering)
            }
            _ => Some(OutboxDelivery::Stalled),
        }
    }

    /// Enrich `chat.updated` / `chat.created`, then emit through the raw
    /// `onEvent`.
    pub(crate) fn emit(&self, mut event: DaemonEvent) {
        match &mut event {
            DaemonEvent::ChatUpdated { chat, .. } | DaemonEvent::ChatCreated { chat, .. } => {
                self.enrich(chat);
            }
            _ => {}
        }
        self.deps.emit_event(event);
    }
}
