use super::*;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuePause, QueuedInput};
use mainframe_types::orchestration::OutboxDelivery;
use mainframe_types::sync::LockExt as _;
use std::collections::HashSet;

/// Store answers shared by every chat of one listing.
#[derive(Default)]
pub(crate) struct EnrichCache {
    project_paths: HashMap<String, Option<String>>,
    queued_chats: Option<HashSet<String>>,
    undecided_chats: Option<HashSet<String>>,
}

impl ChatShared {
    fn has_pending(&self, chat_id: &str) -> bool {
        self.permissions.lock_recover().has_pending(chat_id)
    }

    /// A gate in the chat, or a panel on the Mac's screen.
    fn waits_for_person(&self, chat_id: &str) -> bool {
        self.has_pending(chat_id) || self.orchestration.computer_waiting(chat_id)
    }

    pub(crate) fn enrich_cache(&self) -> EnrichCache {
        EnrichCache {
            project_paths: HashMap::new(),
            queued_chats: self.deps.idle_queue_chat_ids().ok().flatten(),
            undecided_chats: None,
        }
    }

    fn undecided_chats(&self) -> HashSet<String> {
        self.deps
            .chats_awaiting_decision()
            .inspect_err(
                |error| tracing::warn!(%error, "could not read which chats wait for a decision"),
            )
            .unwrap_or_default()
    }

    /// Sets every derived field: display status, background activity, the
    /// directory signals, the side chat's and delegated children's waiting
    /// state, and the agent outbox.
    pub(crate) fn enrich(&self, chat: &mut Chat) {
        self.enrich_with(chat, &mut EnrichCache::default());
    }

    pub(crate) fn enrich_with(&self, chat: &mut Chat, cache: &mut EnrichCache) {
        let session = self
            .active(&chat.id)
            .and_then(|cell| cell.lock_recover().session.clone());
        chat.effective_permission_mode = session
            .as_ref()
            .and_then(|session| session.effective_permission_mode());
        chat.session_effort = session.and_then(|session| session.effort().next);
        let has_pending = self.has_pending(&chat.id);
        // The side chat's gate shows on its parent.
        let side_chat_waiting = chat
            .side_chat_id
            .as_deref()
            .map(|id| self.waits_for_person(id));
        // Apart from `display_status`: no client can answer that panel.
        chat.computer_waiting = self
            .orchestration
            .computer_waiting(&chat.id)
            .then_some(true);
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
        let undecided = cache
            .undecided_chats
            .get_or_insert_with(|| self.undecided_chats());
        chat.orchestration.decision_waiting = undecided.contains(&chat.id).then_some(true);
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
                .any(|id| self.waits_for_person(id))
        });
        let mut outbox = self.orchestration.agent_outbox(&chat.id);
        if queued && let Ok(queue) = self.deps.idle_queue_list(&chat.id) {
            let stored = self.stored_pause(&chat.id, &queue);
            outbox.extend(queue.into_iter().filter_map(|input| {
                let title = input.task_result_title()?.to_owned();
                let from = input.result_tasks().into_iter().next();
                Some(mainframe_types::orchestration::AgentOutboxEntry {
                    delivery: self.task_result_delivery(&chat.id, &input, stored.as_ref()),
                    entry_id: input.uuid,
                    from_chat_id: from.map(|result| result.child_chat_id).unwrap_or_default(),
                    preview: title,
                    system_originated: true,
                })
            }));
        }
        lineage.agent_outbox = (!outbox.is_empty()).then_some(outbox);
    }

    /// A chat listed before its history restores knows its pause only in the
    /// store, read once and only when a waiting result could be held by it.
    fn stored_pause(&self, chat_id: &str, queue: &[QueuedInput]) -> Option<QueuePause> {
        let waiting = queue.iter().any(|input| {
            input.delivery == DeliveryState::Pending && input.task_result_title().is_some()
        });
        if !waiting || self.queue_pauses.contains_key(chat_id) {
            return None;
        }
        self.deps.idle_queue_pause(chat_id).ok().flatten()
    }

    fn task_result_delivery(
        &self,
        chat_id: &str,
        input: &QueuedInput,
        stored: Option<&QueuePause>,
    ) -> Option<OutboxDelivery> {
        let held = self.queue_input_paused(chat_id, Some(&input.uuid))
            || stored.is_some_and(|pause| self.stored_pause_holds(chat_id, pause, &input.uuid));
        match input.delivery {
            DeliveryState::Pending if !held => None,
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
