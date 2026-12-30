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
    credential_chats: Option<HashSet<String>>,
}

/// The chat that shows what `chat` waits for: a side chat's parent, or the one that asked a bot.
fn shows_on(chat: &Chat) -> Option<&str> {
    if is_side_chat(chat) {
        return chat.parent_chat_id.as_ref().and_then(Option::as_deref);
    }
    chat.orchestration.asked_by_chat_id.as_deref()
}

impl ChatShared {
    fn show_request(&self, chat: &mut Chat, project_path: Option<&str>) {
        chat.requires_full_review = Some(true);
        let Some(request) = self.first_gate(&chat.id) else {
            chat.waiting_reason = Some("permission".into());
            return;
        };
        let reason = match request.tool_name.as_str() {
            "AskUserQuestion" => "question",
            "ExitPlanMode" => "plan",
            _ => "permission",
        };
        let full = reason == "plan"
            || serde_json::to_vec(&request.input).map_or(true, |bytes| bytes.len() > 500);
        chat.requires_full_review = full.then_some(true);
        chat.waiting_reason = Some(reason.into());
        let folder = chat.directory_override().or(project_path);
        chat.waiting_text = mainframe_services::push::request_text(&request, folder);
    }

    fn has_pending(&self, chat_id: &str) -> bool {
        self.permissions.lock_recover().has_pending(chat_id)
    }

    pub(crate) fn enrich_cache(&self) -> EnrichCache {
        EnrichCache {
            project_paths: HashMap::new(),
            queued_chats: self.deps.idle_queue_chat_ids().ok().flatten(),
            undecided_chats: None,
            credential_chats: None,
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

    pub(super) fn credential_chats(&self) -> HashSet<String> {
        let waits = self.credential_waits.get();
        waits.map(|waits| waits.waiting_chats()).unwrap_or_default()
    }

    /// Sets every derived field: display status, background activity, the
    /// directory signals, the side chat's and delegated children's waiting
    /// state, and the agent outbox.
    pub(crate) fn enrich(&self, chat: &mut Chat) {
        self.enrich_with(chat, &mut EnrichCache::default());
    }

    fn show_session(&self, chat: &mut Chat) {
        let session = self
            .active(&chat.id)
            .and_then(|cell| cell.lock_recover().session.clone());
        chat.effective_permission_mode = session
            .as_ref()
            .and_then(|session| session.effective_permission_mode());
        chat.session_effort = session.and_then(|session| session.effort().next);
    }

    pub(crate) fn enrich_with(&self, chat: &mut Chat, cache: &mut EnrichCache) {
        self.show_session(chat);
        // A credential request waits for the user like a permission prompt.
        let credential_chats = cache
            .credential_chats
            .get_or_insert_with(|| self.credential_chats());
        let gated = |id: &str| self.has_pending(id) || credential_chats.contains(id);
        // Another chat's panel on the Mac's screen counts too.
        let waits = |id: &str| gated(id) || self.orchestration.computer_waiting(id).is_some();
        let has_pending = gated(&chat.id);
        (chat.waiting_reason, chat.waiting_text) = (None, None);
        chat.requires_full_review = None;
        self.show_clocks(chat);
        let project_path = self.project_fallback(chat, &mut cache.project_paths);
        if has_pending {
            self.show_request(chat, project_path);
        }
        // The side chat has no row of its own: what it does shows on its parent.
        let side_id = chat.side_chat_id.as_deref();
        let side = side_id.and_then(|id| self.chat_or_db(id));
        let side_chat_waiting = side_id.map(|id| {
            let delegated = side.iter().flat_map(|s| &s.orchestration.active_child_ids);
            waits(id) || delegated.into_iter().any(|child| waits(child))
        });
        chat.side_chat_running =
            side_id.map(|_| side.as_ref().is_some_and(|side| self.shows_work(side)));
        (chat.side_chat_updated_at, chat.side_chat_unread_at) =
            side.map_or((None, None), |side| (Some(side.updated_at), side.unread_at));
        // Apart from `display_status`: no client can answer that panel.
        chat.computer_waiting = self.orchestration.computer_waiting(&chat.id);
        let live = self.deps.tracker_list_live(&chat.id);
        enrich_chat(chat, has_pending, &live, project_path, side_chat_waiting);
        let queued = cache
            .queued_chats
            .as_ref()
            .is_none_or(|ids| ids.contains(&chat.id));
        let undecided = cache
            .undecided_chats
            .get_or_insert_with(|| self.undecided_chats());
        chat.orchestration.decision_waiting = undecided.contains(&chat.id).then_some(true);
        self.enrich_orchestration(chat, queued, waits);
    }

    fn project_fallback<'a>(
        &self,
        chat: &Chat,
        paths: &'a mut HashMap<String, Option<String>>,
    ) -> Option<&'a str> {
        if chat.worktree_path.is_some() || chat.bound_project_path.is_some() {
            return None;
        }
        paths
            .entry(chat.project_id.clone())
            .or_insert_with(|| self.deps.projects_get_path(&chat.project_id))
            .as_deref()
    }

    /// `delegated_waiting` follows live gates, as `side_chat_waiting` does,
    /// so a permission prompt anywhere in the chat's open task subtree shows
    /// on it the moment it opens, and so does that of a bot it asked. `None`
    /// when the chat has neither unfinished delegated tasks nor questions.
    fn enrich_orchestration(&self, chat: &mut Chat, queued: bool, waits: impl Fn(&str) -> bool) {
        let lineage = &mut chat.orchestration;
        let mut below = lineage
            .active_child_ids
            .iter()
            .chain(&lineage.asked_child_ids)
            .peekable();
        lineage.delegated_waiting = below.peek().is_some().then(|| below.any(|id| waits(id)));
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
    /// `onEvent`. An update of a side chat, or of a bot's answer, follows one of the chat that
    /// carries its state.
    pub(crate) fn emit(&self, mut event: DaemonEvent) {
        if let DaemonEvent::ChatUpdated { chat, .. } = &event
            && let Some(carrier) = shows_on(chat)
            && let Some(chat) = self.chat_or_db(carrier)
        {
            self.emit(DaemonEvent::ChatUpdated { chat, reason: None });
        }
        match &mut event {
            DaemonEvent::ChatUpdated { chat, .. } | DaemonEvent::ChatCreated { chat, .. } => {
                self.enrich(chat);
            }
            _ => {}
        }
        self.deps.emit_event(event);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{FakeDeps, test_chat};

    #[test]
    fn listing_reads_the_project_path_when_first_needed() {
        let dir = tempfile::tempdir().unwrap();
        let present = dir.path().to_str().unwrap();
        let missing = dir.path().join("gone").to_str().unwrap().to_owned();
        let deps = FakeDeps::arc();
        deps.set_project_path(present);
        let shared = ChatShared::new(deps.clone());
        let mut cache = shared.enrich_cache();

        let mut worktree = test_chat("worktree");
        worktree.worktree_path = Some(present.into());
        shared.enrich_with(&mut worktree, &mut cache);
        assert_eq!(worktree.worktree_missing, Some(true));
        assert_eq!(worktree.missing_directory_path.as_deref(), Some(present));

        let mut bound = test_chat("bound");
        bound.bound_project_path = Some(missing.clone());
        shared.enrich_with(&mut bound, &mut cache);
        assert_eq!(bound.worktree_missing, Some(false));
        assert_eq!(bound.missing_directory_path.as_ref(), Some(&missing));

        deps.set_project_path(&missing);
        let mut scratch = test_chat("scratch");
        scratch.scratch_path = Some(present.into());
        shared.enrich_with(&mut scratch, &mut cache);
        assert_eq!(scratch.missing_directory_path.as_ref(), Some(&missing));

        deps.set_project_path(present);
        let mut plain = test_chat("plain");
        shared.enrich_with(&mut plain, &mut cache);
        assert_eq!(plain.missing_directory_path, Some(missing));
    }
}
